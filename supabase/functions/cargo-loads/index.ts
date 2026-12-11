/*
 * Globall Cloud — Loads (بار) API.
 *
 * Replaces the "barekra" workbook sheet and the per-customer WhatsApp photo
 * routine: goods are received in Dubai into the open load (customer GC code,
 * type, boxes, pieces, photos), the load is shipped, each customer's goods are
 * photographed and weighed in Erbil, priced per kg by type and customer, and
 * delivered. Every step can notify the customer in the portal and produces a
 * ready-to-send WhatsApp text.
 *
 * Gateway: verify_jwt = true. The caller is authenticated again in code
 * (getUser + active staff row + role) and the tables are service-role only.
 *
 * Access model
 *   money    super_admin, admin, accountant, finance: prices, amounts, profit
 *   rates    super_admin, admin, accountant: price list, customer prices,
 *            exchange rate, carrier prices, closing and reopening loads
 *   dubai    super_admin, admin, warehouse_uae, and operations/warehouse
 *            staff of the Dubai branch (or of every branch): receive goods,
 *            open and ship loads
 *   erbil    super_admin, admin, warehouse_erbil, and operations/warehouse
 *            staff of the Erbil branch (or of every branch): arrival, weight
 *   deliver  erbil staff, delivery, driver: mark goods delivered
 * Field roles never receive prices, amounts or profit.
 */
import { createClient } from 'npm:@supabase/supabase-js@2'

const ORIGINS = new Set(['https://globall-cloud.pages.dev'])
const ROLES = new Set(['super_admin','admin','accountant','finance','operations','warehouse','warehouse_uae','warehouse_erbil','delivery','driver'])
const MONEY_ROLES = new Set(['super_admin','admin','accountant','finance'])
const RATE_ROLES = new Set(['super_admin','admin','accountant'])
const FIXED_BRANCH: Record<string, string> = { warehouse_uae: 'dubai', warehouse_erbil: 'erbil' }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ITEM_TYPE = /^[A-Z0-9][A-Z0-9 .&/+-]{0,39}$/
const LOAD_CODE = /^[0-9A-Za-z][0-9A-Za-z+()/ -]{0,39}$/
const BUCKET = 'warehouse-receipts'
const SIGNED_URL_TTL = 60 * 60 * 6
const MAX_PHOTOS = 8
const MAX_PHOTO_BYTES = 12 * 1024 * 1024
const MAX_TOTAL_PHOTO_BYTES = 48 * 1024 * 1024
const PHOTO_MIME_BY_EXTENSION: Record<string, string[]> = {
  jpg: ['image/jpeg','image/jpg','image/pjpeg'], jpeg: ['image/jpeg','image/jpg','image/pjpeg'],
  png: ['image/png'], webp: ['image/webp'], heic: ['image/heic','image/heif'], heif: ['image/heif','image/heic'],
}
// Spellings found in the workbook for the same goods type.
const TYPE_ALIASES: Record<string, string> = {
  SHINE: 'SHEIN', SHIEN: 'SHEIN', SHAIN: 'SHEIN', SHEN: 'SHEIN', SHEEN: 'SHEIN',
  ELC: 'E.L.C', 'E.L.C.': 'E.L.C', 'E L C': 'E.L.C',
  COS: 'C.O.S', 'C.O.S.': 'C.O.S', 'C O S': 'C.O.S',
  'I HERB': 'IHERB', 'I-HERB': 'IHERB',
  CARPART: 'CAR PART', 'CAR PARTS': 'CAR PART', CARPARTS: 'CAR PART',
  'CARPART GAWRA': 'CAR PART GAWRA', 'CAR PARTS GAWRA': 'CAR PART GAWRA',
}
const STATUS_FLOW: Record<string, string[]> = {
  receiving: ['shipped'],
  shipped: ['receiving', 'arrived'],
  arrived: ['shipped', 'closed'],
  closed: ['arrived'],
}

class Fail extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}
const bad = (m: string) => new Fail(400, m)
const forbidden = (m = 'Permission required') => new Fail(403, m)

const cors = (req: Request) => ({
  'Access-Control-Allow-Origin': ORIGINS.has(req.headers.get('origin') || '') ? (req.headers.get('origin') || '') : 'https://globall-cloud.pages.dev',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-auth-token',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Cache-Control': 'no-store',
  'Vary': 'Origin',
})
const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(req) } })
const text = (v: unknown) => String(v ?? '').trim()
const round2 = (n: number) => Math.round(n * 100) / 100
const has = (o: Record<string, unknown>, k: string) => Object.prototype.hasOwnProperty.call(o, k)

function cleanGc(v: unknown) {
  const s = text(v).normalize('NFKC').toUpperCase().replace(/[–—−]/g, '-').replace(/\s+/g, '')
  if (!s) return null
  const withPrefix = /^GC-/.test(s) ? s : /^GC\d/.test(s) ? 'GC-' + s.slice(2) : /^\d{1,8}$/.test(s) ? 'GC-' + s : s
  return /^GC-[A-Z0-9-]{2,30}$/.test(withPrefix) ? withPrefix : null
}
export function itemType(v: unknown) {
  const s = text(v).normalize('NFKC').toUpperCase().replace(/\s+/g, ' ')
  const t = TYPE_ALIASES[s] ?? s
  if (!ITEM_TYPE.test(t)) throw bad('Goods type is required (letters, digits, space . & / + -)')
  return t
}
function wholeNumber(v: unknown, label: string, max: number, fallback: number | null = 0) {
  if (v === null || v === undefined || text(v) === '') return fallback
  const n = Number(v)
  if (!Number.isInteger(n) || n < 0 || n > max) throw bad(`${label} must be a whole number from 0 to ${max}`)
  return n
}
function decimal(v: unknown, label: string, max: number) {
  if (v === null || v === undefined || text(v) === '') return null
  const n = Number(String(v).replace(',', '.'))
  if (!Number.isFinite(n) || n < 0 || n >= max) throw bad(`${label} must be a number from 0 to ${max}`)
  return round2(n)
}
function uuid(v: unknown, label: string) {
  const s = text(v)
  if (!UUID.test(s)) throw bad(`${label} is required`)
  return s.toLowerCase()
}
function isoDate(v: unknown) {
  const s = text(v)
  if (!s) return new Date().toISOString().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s + 'T00:00:00Z'))) throw bad('Received date must be YYYY-MM-DD')
  return s
}
function shortText(v: unknown, label: string, max: number) {
  const s = text(v)
  if (s.length > max) throw bad(`${label} must be at most ${max} characters`)
  return s || null
}
function photoMimeType(file: File) {
  const extension = String(file.name || '').split('.').pop()?.toLowerCase() || ''
  const allowed = PHOTO_MIME_BY_EXTENSION[extension]
  if (!allowed) return null
  const supplied = String(file.type || '').split(';')[0].trim().toLowerCase()
  if (supplied && !allowed.includes(supplied)) return null
  return supplied === 'image/pjpeg' || supplied === 'image/jpg' ? 'image/jpeg' : (supplied || allowed[0])
}
const safeName = (name: string) => (String(name || 'photo').normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').slice(-60)) || 'photo.jpg'

function branchOf(staff: any): string | null {
  const role = String(staff?.role || '').toLowerCase()
  if (FIXED_BRANCH[role]) return FIXED_BRANCH[role]
  const b = String(staff?.branch || 'all').normalize('NFKC').trim().toLowerCase()
  if (!b || b === 'all') return null
  return b === 'uae' ? 'dubai' : b
}
export function caps(staff: any) {
  const role = String(staff?.role || '')
  const branch = branchOf(staff)
  const admin = role === 'super_admin' || role === 'admin'
  const yard = role === 'operations' || role === 'warehouse'
  const dubai = admin || role === 'warehouse_uae' || (yard && (branch === null || branch === 'dubai'))
  const erbil = admin || role === 'warehouse_erbil' || (yard && (branch === null || branch === 'erbil'))
  const rates = RATE_ROLES.has(role)
  return { role, money: MONEY_ROLES.has(role), rates, dubai, erbil, deliver: erbil || role === 'delivery' || role === 'driver', manage: dubai || rates }
}
type Caps = ReturnType<typeof caps>

function failure(req: Request, e: unknown) {
  if (e instanceof Fail) return json(req, { error: e.message }, e.status)
  const m = e && typeof e === 'object' ? String((e as any).message || '') : ''
  const code = e && typeof e === 'object' ? String((e as any).code || '') : ''
  if (/cargo_load_not_receiving/.test(m)) return json(req, { error: 'This load is no longer receiving goods. Open a new load.', code: 'load_not_receiving' }, 409)
  if (/cargo_load_closed/.test(m)) return json(req, { error: 'This load is closed.', code: 'load_closed' }, 409)
  if (/cargo_(load|item)_not_found/.test(m)) return json(req, { error: 'Not found' }, 404)
  if (code === '23505') return json(req, { error: 'Already exists', code: 'duplicate' }, 409)
  if (code === '23514' || code === '22P02' || code === '22003') return json(req, { error: 'A value is out of range', code: 'invalid_value' }, 400)
  console.error('cargo-loads error', m || (e instanceof Error ? e.message : JSON.stringify(e)))
  return json(req, { error: 'Internal server error' }, 500)
}

async function actor(req: Request) {
  const url = Deno.env.get('SUPABASE_URL')!
  const anon = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY')!
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const auth = req.headers.get('Authorization') || ''
  if (!/^Bearer\s+/i.test(auth)) throw new Fail(401, 'Unauthorized')
  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { headers: { Authorization: auth } } })
  const { data: userData, error: userError } = await authClient.auth.getUser()
  if (userError || !userData.user) throw new Fail(401, 'Unauthorized')
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  const { data: staff, error } = await admin.from('staff').select('id,full_name,role,branch,is_active').eq('id', userData.user.id).maybeSingle()
  if (error) throw error
  if (!staff?.is_active || !ROLES.has(String(staff.role))) throw new Fail(403, 'Forbidden')
  return { admin, staff, can: caps(staff) }
}

// ---------- shaping ----------
const photoCount = (v: unknown) => Array.isArray(v) ? v.length : 0
export function itemOut(row: any, can: Caps) {
  const out: Record<string, unknown> = {
    id: row.id, load_id: row.load_id, directory_customer_id: row.directory_customer_id ?? null,
    gc_code: row.gc_code ?? null, customer_label: row.customer_label, item_type: row.item_type,
    boxes: row.boxes ?? 0, pieces: row.pieces ?? 0,
    dubai_weight_kg: row.dubai_weight_kg ?? null, weight_kg: row.weight_kg ?? null,
    dubai_received_dates: row.dubai_received_dates ?? [],
    dubai_photo_count: photoCount(row.dubai_photos), erbil_photo_count: photoCount(row.erbil_photos),
    erbil_arrived_at: row.erbil_arrived_at ?? null, delivery_driver: row.delivery_driver ?? null,
    delivered_at: row.delivered_at ?? null, payment_status: row.payment_status || 'unpaid',
    notes: row.notes ?? null, created_at: row.created_at ?? null, updated_at: row.updated_at ?? null,
  }
  if (can.money) {
    out.rate_usd_per_kg = row.rate_usd_per_kg ?? null
    out.amount_usd = row.amount_usd ?? null
  }
  return out
}
export function loadOut(row: any, can: Caps, totals?: any) {
  const out: Record<string, unknown> = {
    id: row.id, load_code: row.load_code, status: row.status, carrier_name: row.carrier_name,
    notes: row.notes ?? null, opened_at: row.opened_at, shipped_at: row.shipped_at ?? null,
    arrived_at: row.arrived_at ?? null, closed_at: row.closed_at ?? null,
    lines: totals?.lines ?? 0, customers: totals?.customers ?? 0, boxes: totals?.boxes ?? 0, pieces: totals?.pieces ?? 0,
    dubai_weight_kg: Number(totals?.dubai_weight_kg ?? 0), weight_kg: Number(totals?.weight_kg ?? 0),
    arrived_lines: totals?.arrived_lines ?? 0, delivered_lines: totals?.delivered_lines ?? 0,
  }
  if (can.money) {
    out.fx_iqd_per_usd = Number(row.fx_iqd_per_usd ?? 1680)
    out.carrier_rates = row.carrier_rates ?? {}
    out.amount_usd = Number(totals?.amount_usd ?? 0)
    out.paid_lines = totals?.paid_lines ?? 0
  }
  return out
}

// The workbook's per-load summary: kg per type × carrier price, against what
// the customers pay, gives the load's profit.
export function loadSummary(load: any, items: any[], rateCard: any[], can: Caps) {
  const carrierFor = (type: string) => {
    const own = load?.carrier_rates && typeof load.carrier_rates === 'object' ? Number((load.carrier_rates as any)[type]) : NaN
    if (Number.isFinite(own)) return own
    const card = rateCard.find((r) => r.item_type === type)
    return card ? Number(card.carrier_usd_per_kg) : null
  }
  const byType = new Map<string, any>()
  for (const i of items) {
    const t = byType.get(i.item_type) ?? { item_type: i.item_type, lines: 0, boxes: 0, pieces: 0, weight_kg: 0, amount_usd: 0, unweighed: 0, unpriced: 0 }
    t.lines++; t.boxes += Number(i.boxes || 0); t.pieces += Number(i.pieces || 0)
    if (i.weight_kg === null || i.weight_kg === undefined) t.unweighed++
    else t.weight_kg = round2(t.weight_kg + Number(i.weight_kg))
    if (i.rate_usd_per_kg === null || i.rate_usd_per_kg === undefined) t.unpriced++
    t.amount_usd = round2(t.amount_usd + Number(i.amount_usd || 0))
    byType.set(i.item_type, t)
  }
  const types = [...byType.values()].sort((a, b) => b.weight_kg - a.weight_kg || a.item_type.localeCompare(b.item_type))
  const fx = Number(load?.fx_iqd_per_usd ?? 1680)
  const total: Record<string, unknown> = {
    lines: items.length, customers: new Set(items.map((i) => i.directory_customer_id || String(i.customer_label || '').toUpperCase())).size,
    boxes: types.reduce((s, t) => s + t.boxes, 0), pieces: types.reduce((s, t) => s + t.pieces, 0),
    weight_kg: round2(types.reduce((s, t) => s + t.weight_kg, 0)),
    unweighed: types.reduce((s, t) => s + t.unweighed, 0),
  }
  if (!can.money) return { types: types.map(({ amount_usd, unpriced, ...t }) => t), total }
  let carrier = 0, amount = 0, missingCarrier = 0
  for (const t of types) {
    const rate = carrierFor(t.item_type)
    t.carrier_usd_per_kg = rate
    t.carrier_cost_usd = rate === null ? null : round2(t.weight_kg * rate)
    t.profit_usd = rate === null ? null : round2(t.amount_usd - t.carrier_cost_usd)
    if (rate === null) missingCarrier++
    carrier += t.carrier_cost_usd ?? 0
    amount += t.amount_usd
  }
  Object.assign(total, {
    amount_usd: round2(amount), amount_iqd: Math.round(amount * fx), carrier_cost_usd: round2(carrier),
    profit_usd: round2(amount - carrier), profit_iqd: Math.round((amount - carrier) * fx),
    unpriced: types.reduce((s, t) => s + t.unpriced, 0), missing_carrier_rates: missingCarrier,
    paid_usd: round2(items.filter((i) => i.payment_status === 'paid').reduce((s, i) => s + Number(i.amount_usd || 0), 0)),
    fx_iqd_per_usd: fx,
  })
  return { types, total }
}

// Left-to-right isolate: keeps "14.2 kg", "48-52" and prices in order inside Kurdish text (WhatsApp honours it).
const iso = (s: unknown) => '\u2066' + String(s) + '\u2069'
const fmt = (n: unknown) => {
  const v = Number(n)
  return Number.isFinite(v) ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '-'
}
export function whatsappText(stage: 'dubai' | 'erbil' | 'delivered', load: any, item: any, receipt: { boxes?: number, pieces?: number, photos?: number } = {}) {
  const who = [item.gc_code, item.customer_label && item.customer_label !== item.gc_code ? item.customer_label : null].filter(Boolean).join(' · ')
  const head = `Globall Cloud | ${who}`
  if (stage === 'dubai') return [head, `✅ کاڵاکانت لە دوبەی وەرگیران · بار ${iso(load.load_code)}`, `جۆر: ${iso(item.item_type)}`,
    `کارتۆن: ${receipt.boxes ?? item.boxes} · دانە: ${receipt.pieces ?? item.pieces}`,
    receipt.photos ? `${receipt.photos} وێنە` : null].filter(Boolean).join('\n')
  if (stage === 'erbil') {
    const fx = Number(load.fx_iqd_per_usd ?? 1680)
    const amount = Number(item.amount_usd)
    const priced = item.weight_kg !== null && item.weight_kg !== undefined && item.rate_usd_per_kg !== null && item.rate_usd_per_kg !== undefined
    return [head, `📦 کاڵاکانت گەیشتنە هەولێر · بار ${iso(load.load_code)}`, `جۆر: ${iso(item.item_type)} · کارتۆن: ${item.boxes}`,
      item.weight_kg !== null && item.weight_kg !== undefined ? `کێش: ${iso(fmt(item.weight_kg) + ' kg')}` : null,
      priced ? `نرخ: ${iso(`${fmt(item.weight_kg)} kg × ${fmt(item.rate_usd_per_kg)}$ = ${fmt(amount)}$`)}` : null,
      priced ? `بە دینار: ${iso(fmt(Math.round(amount * fx)) + ' IQD')}` : null].filter(Boolean).join('\n')
  }
  return [head, `🚚 کاڵاکانت گەیەندران · بار ${iso(load.load_code)}`, `جۆر: ${iso(item.item_type)} · کارتۆن: ${item.boxes}`,
    item.delivery_driver ? `شۆفێر: ${item.delivery_driver}` : null].filter(Boolean).join('\n')
}

// ---------- data access ----------
async function getLoad(admin: any, id: string) {
  const { data, error } = await admin.from('cargo_loads').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  if (!data) throw new Fail(404, 'Load not found')
  return data
}
async function getItem(admin: any, id: string) {
  const { data, error } = await admin.from('cargo_load_items').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  if (!data) throw new Fail(404, 'Line not found')
  return data
}
async function rateCard(admin: any) {
  const { data, error } = await admin.from('cargo_rate_card').select('*').order('sort_order').order('item_type')
  if (error) throw error
  return data ?? []
}
async function findCustomer(admin: any, gc: string) {
  const { data, error } = await admin.from('customer_directory')
    .select('id,gc_code,normalized_gc_code,code,name,whatsapp_phone,phone,whatsapp_group_name,auth_user_id,is_active')
    .or(`gc_code.eq.${gc},normalized_gc_code.eq.${gc},code.eq.${gc}`).limit(1)
  if (error) throw error
  return (data ?? [])[0] ?? null
}
async function signPaths(admin: any, paths: string[]) {
  if (!paths.length) return new Map<string, string>()
  const { data, error } = await admin.storage.from(BUCKET).createSignedUrls(paths, SIGNED_URL_TTL)
  if (error) throw error
  const out = new Map<string, string>()
  for (const r of data ?? []) if (r?.path && r?.signedUrl) out.set(r.path, r.signedUrl)
  return out
}
const photoPaths = (v: unknown) => (Array.isArray(v) ? v : []).map((p: any) => typeof p === 'string' ? p : text(p?.path)).filter(Boolean)

async function uploadPhotos(admin: any, form: FormData, prefix: string, required: boolean) {
  const files = form.getAll('photos').filter((x): x is File => x instanceof File && x.size > 0)
  if (required && !files.length) throw bad('At least one photo is required')
  if (files.length > MAX_PHOTOS) throw bad(`At most ${MAX_PHOTOS} photos at a time`)
  const types = files.map(photoMimeType)
  if (types.some((t) => !t)) throw bad('Unsupported photo type. Use JPEG, PNG, WebP or HEIC/HEIF images.')
  if (files.some((f) => f.size > MAX_PHOTO_BYTES)) throw bad('Each photo must be 12 MB or smaller')
  if (files.reduce((s, f) => s + f.size, 0) > MAX_TOTAL_PHOTO_BYTES) throw bad('All photos together must be 48 MB or smaller')
  const uploaded: string[] = []
  const at = new Date().toISOString()
  try {
    for (let i = 0; i < files.length; i++) {
      const path = `${prefix}/${crypto.randomUUID()}-${safeName(files[i].name)}`
      const { error } = await admin.storage.from(BUCKET).upload(path, files[i], { contentType: types[i]!, upsert: false })
      if (error) throw error
      uploaded.push(path)
    }
  } catch (e) {
    if (uploaded.length) await admin.storage.from(BUCKET).remove(uploaded)
    console.error('cargo-loads photo upload failed', e instanceof Error ? e.message : String((e as any)?.message || e))
    throw new Fail(502, 'Photo upload failed; nothing was saved. Try again.')
  }
  return { paths: uploaded, photos: uploaded.map((path) => ({ path, at })) }
}

async function notifyCustomer(admin: any, customerId: string | null, eventKey: string, kind: string, title: string, body: string) {
  if (!customerId) return { linked: false, queued: false }
  try {
    const { data: c, error } = await admin.from('customer_directory').select('auth_user_id').eq('id', customerId).maybeSingle()
    if (error) throw error
    if (!c?.auth_user_id) return { linked: false, queued: false }
    const r = await admin.from('customer_notifications').upsert(
      { customer_user_id: c.auth_user_id, kind, event_key: eventKey, title, body, action_url: '/#cargo' },
      { onConflict: 'customer_user_id,event_key', ignoreDuplicates: true })
    if (r.error) throw r.error
    return { linked: true, queued: true }
  } catch (e) {
    console.error('cargo-loads notify failed', e instanceof Error ? e.message : String((e as any)?.message || e))
    return { linked: true, queued: false }
  }
}

async function audit(admin: any, staff: any, action: string, entityId: string, details: Record<string, unknown>) {
  const r = await admin.from('staff_activity_log').insert({ staff_id: staff.id, staff_name: staff.full_name, action: `cargo.${action}`, target_id: String(entityId), details: JSON.stringify(details) })
  if (r?.error) console.error('cargo-loads audit failed', r.error.message)
}

// ---------- reads ----------
async function listLoads(admin: any, can: Caps, url: URL) {
  const status = text(url.searchParams.get('status'))
  let q = admin.from('cargo_loads').select('*').order('opened_at', { ascending: false }).limit(120)
  if (status && STATUS_FLOW[status]) q = q.eq('status', status)
  const { data, error } = await q
  if (error) throw error
  const loads = data ?? []
  const totals = new Map<string, any>()
  if (loads.length) {
    const t = await admin.from('cargo_load_totals').select('*').in('load_id', loads.map((l: any) => l.id))
    if (t.error) throw t.error
    for (const r of t.data ?? []) totals.set(String(r.load_id), r)
  }
  return { loads: loads.map((l: any) => loadOut(l, can, totals.get(String(l.id)))) }
}

async function loadDetail(admin: any, can: Caps, id: string) {
  const load = await getLoad(admin, id)
  const rows: any[] = []
  for (let from = 0; from < 20000; from += 1000) {
    const r = await admin.from('cargo_load_items').select('*').eq('load_id', id).order('customer_label').order('item_type').range(from, from + 999)
    if (r.error) throw r.error
    rows.push(...(r.data ?? []))
    if ((r.data ?? []).length < 1000) break
  }
  const card = can.money ? await rateCard(admin) : []
  const summary = loadSummary(load, rows, card, can)
  const totals = { lines: summary.total.lines, customers: summary.total.customers, boxes: summary.total.boxes, pieces: summary.total.pieces,
    weight_kg: summary.total.weight_kg, amount_usd: (summary.total as any).amount_usd ?? 0,
    arrived_lines: rows.filter((r) => r.erbil_arrived_at).length, delivered_lines: rows.filter((r) => r.delivered_at).length,
    paid_lines: rows.filter((r) => r.payment_status === 'paid').length,
    dubai_weight_kg: round2(rows.reduce((s, r) => s + Number(r.dubai_weight_kg || 0), 0)) }
  return { load: loadOut(load, can, totals), items: rows.map((r) => itemOut(r, can)), summary }
}

async function itemDetail(admin: any, can: Caps, id: string) {
  const item = await getItem(admin, id)
  const load = await getLoad(admin, item.load_id)
  const dubai = photoPaths(item.dubai_photos), erbil = photoPaths(item.erbil_photos)
  const signed = await signPaths(admin, [...dubai, ...erbil])
  let customer = null
  if (item.directory_customer_id) {
    const r = await admin.from('customer_directory').select('id,gc_code,name,whatsapp_phone,phone,whatsapp_group_name,auth_user_id').eq('id', item.directory_customer_id).maybeSingle()
    if (r.error) throw r.error
    if (r.data) customer = { id: r.data.id, gc_code: r.data.gc_code, name: r.data.name, whatsapp_phone: r.data.whatsapp_phone || r.data.phone || null, whatsapp_group_name: r.data.whatsapp_group_name || null, has_account: Boolean(r.data.auth_user_id) }
  }
  const stage = item.delivered_at ? 'delivered' : item.erbil_arrived_at ? 'erbil' : 'dubai'
  // The WhatsApp text quotes the customer's own amount, which only money roles may read.
  const shareItem = can.money ? item : { ...item, rate_usd_per_kg: null }
  return {
    load: loadOut(load, can), item: itemOut(item, can), customer,
    dubai_photos: dubai.map((p) => signed.get(p)).filter(Boolean),
    erbil_photos: erbil.map((p) => signed.get(p)).filter(Boolean),
    whatsapp_text: whatsappText(stage as any, load, shareItem),
  }
}

async function rates(admin: any, can: Caps) {
  const card = await rateCard(admin)
  if (!can.money) return { types: card.filter((r: any) => r.is_active !== false).map((r: any) => ({ item_type: r.item_type })) }
  const { data, error } = await admin.from('cargo_customer_rates').select('directory_customer_id,item_type,sell_usd_per_kg,updated_at').order('item_type')
  if (error) throw error
  const custRates = data ?? []
  const ids = [...new Set(custRates.map((r: any) => String(r.directory_customer_id)))]
  const names = new Map<string, any>()
  for (let i = 0; i < ids.length; i += 200) {
    const r = await admin.from('customer_directory').select('id,gc_code,name').in('id', ids.slice(i, i + 200))
    if (r.error) throw r.error
    for (const c of r.data ?? []) names.set(String(c.id), c)
  }
  return {
    types: card.map((r: any) => ({ item_type: r.item_type, sell_usd_per_kg: Number(r.sell_usd_per_kg), carrier_usd_per_kg: Number(r.carrier_usd_per_kg), sort_order: r.sort_order, is_active: r.is_active !== false })),
    customer_rates: custRates.map((r: any) => ({ ...r, sell_usd_per_kg: Number(r.sell_usd_per_kg), gc_code: names.get(String(r.directory_customer_id))?.gc_code ?? null, name: names.get(String(r.directory_customer_id))?.name ?? null })),
  }
}

async function customerLookup(admin: any, can: Caps, url: URL) {
  const gc = cleanGc(url.searchParams.get('code'))
  if (!gc) throw bad('GC customer code is required')
  const c = await findCustomer(admin, gc)
  if (!c) return { customer: null }
  const out: Record<string, unknown> = { id: c.id, gc_code: c.gc_code || gc, name: c.name, whatsapp_phone: c.whatsapp_phone || c.phone || null, whatsapp_group_name: c.whatsapp_group_name || null, has_account: Boolean(c.auth_user_id), is_active: c.is_active !== false }
  if (can.money) {
    const r = await admin.from('cargo_customer_rates').select('item_type,sell_usd_per_kg').eq('directory_customer_id', c.id)
    if (r.error) throw r.error
    out.rates = r.data ?? []
  }
  return { customer: out }
}

// ---------- writes ----------
async function nextLoadCode(admin: any) {
  const { data, error } = await admin.from('cargo_loads').select('load_code').order('opened_at', { ascending: false }).limit(500)
  if (error) throw error
  let max = 0
  for (const r of data ?? []) for (const m of String(r.load_code).matchAll(/\d+/g)) max = Math.max(max, Number(m[0]))
  return String(max + 1)
}

async function createLoad(admin: any, staff: any, can: Caps, body: any) {
  if (!can.manage) throw forbidden('Only Dubai warehouse staff or managers can open a load')
  const code = text(body.load_code) || await nextLoadCode(admin)
  if (!LOAD_CODE.test(code)) throw bad('Load number may use letters, digits, space ( ) / + -')
  const card = await rateCard(admin)
  const carrierRates: Record<string, number> = {}
  for (const r of card) if (r.is_active !== false) carrierRates[r.item_type] = Number(r.carrier_usd_per_kg)
  const fx = can.rates && body.fx_iqd_per_usd !== undefined ? decimal(body.fx_iqd_per_usd, 'Exchange rate', 100000) : null
  const row: Record<string, unknown> = { load_code: code, status: 'receiving', carrier_rates: carrierRates, notes: shortText(body.notes, 'Notes', 2000), created_by: staff.id, updated_by: staff.id }
  if (fx) row.fx_iqd_per_usd = fx
  // Keep the exchange rate of the previous load unless someone with rights changes it.
  if (!fx) {
    const prev = await admin.from('cargo_loads').select('fx_iqd_per_usd').order('opened_at', { ascending: false }).limit(1)
    if (!prev.error && prev.data?.[0]?.fx_iqd_per_usd) row.fx_iqd_per_usd = Number(prev.data[0].fx_iqd_per_usd)
  }
  const { data, error } = await admin.from('cargo_loads').insert(row).select('*').single()
  if (error) throw error
  await audit(admin, staff, 'load_created', data.id, { load_code: code })
  return { load: loadOut(data, can) }
}

async function updateLoad(admin: any, staff: any, can: Caps, body: any) {
  const id = uuid(body.id, 'Load id')
  const load = await getLoad(admin, id)
  const patch: Record<string, unknown> = {}
  if (has(body, 'load_code') || has(body, 'notes')) {
    if (!can.manage) throw forbidden()
    if (has(body, 'load_code')) { const c = text(body.load_code); if (!LOAD_CODE.test(c)) throw bad('Load number may use letters, digits, space ( ) / + -'); patch.load_code = c }
    if (has(body, 'notes')) patch.notes = shortText(body.notes, 'Notes', 2000)
  }
  if (has(body, 'fx_iqd_per_usd') || has(body, 'carrier_rates') || has(body, 'carrier_name')) {
    if (!can.rates) throw forbidden('Only managers and accountants can change prices')
    if (has(body, 'fx_iqd_per_usd')) { const fx = decimal(body.fx_iqd_per_usd, 'Exchange rate', 100000); if (!fx) throw bad('Exchange rate must be above 0'); patch.fx_iqd_per_usd = fx }
    if (has(body, 'carrier_name')) { const n = shortText(body.carrier_name, 'Carrier', 60); if (!n) throw bad('Carrier is required'); patch.carrier_name = n }
    if (has(body, 'carrier_rates')) {
      if (!body.carrier_rates || typeof body.carrier_rates !== 'object' || Array.isArray(body.carrier_rates)) throw bad('Carrier prices must be an object')
      const out: Record<string, number> = {}
      for (const [k, v] of Object.entries(body.carrier_rates)) { const r = decimal(v, `Carrier price for ${k}`, 10000); if (r !== null) out[itemType(k)] = r }
      patch.carrier_rates = out
    }
  }
  if (!Object.keys(patch).length) throw bad('Nothing to change')
  if (load.status === 'closed' && (has(patch, 'load_code') || has(patch, 'carrier_rates') || has(patch, 'fx_iqd_per_usd'))) throw new Fail(409, 'This load is closed. Reopen it first.')
  patch.updated_by = staff.id
  const { data, error } = await admin.from('cargo_loads').update(patch).eq('id', id).select('*').single()
  if (error) throw error
  await audit(admin, staff, 'load_updated', id, { fields: Object.keys(patch).filter((k) => k !== 'updated_by') })
  return { load: loadOut(data, can) }
}

async function setLoadStatus(admin: any, staff: any, can: Caps, body: any) {
  const id = uuid(body.id, 'Load id')
  const to = text(body.status)
  const load = await getLoad(admin, id)
  if (!STATUS_FLOW[load.status]?.includes(to)) throw new Fail(409, `A ${load.status} load cannot become ${to || 'that'}`)
  const allowed = to === 'closed' || load.status === 'closed' ? can.rates
    : to === 'arrived' ? (can.erbil || can.manage)
    : can.manage
  if (!allowed) throw forbidden()
  const now = new Date().toISOString()
  const patch: Record<string, unknown> = { status: to, updated_by: staff.id }
  if (to === 'shipped') patch.shipped_at = load.shipped_at || now
  if (to === 'arrived') patch.arrived_at = load.arrived_at || now
  if (to === 'closed') patch.closed_at = now
  if (load.status === 'closed') patch.closed_at = null
  const { data, error } = await admin.from('cargo_loads').update(patch).eq('id', id).eq('status', load.status).select('*').maybeSingle()
  if (error) throw error
  if (!data) throw new Fail(409, 'The load changed meanwhile. Reload and try again.')
  await audit(admin, staff, 'load_status', id, { from: load.status, to })
  return { load: loadOut(data, can) }
}

async function dubaiReceive(admin: any, staff: any, can: Caps, form: FormData) {
  if (!can.dubai) throw forbidden('Only Dubai warehouse staff can receive goods')
  const loadId = uuid(form.get('load_id'), 'Load')
  const load = await getLoad(admin, loadId)
  if (load.status !== 'receiving') throw new Fail(409, 'This load is no longer receiving goods. Open a new load.')
  const type = itemType(form.get('item_type'))
  const boxes = wholeNumber(form.get('boxes'), 'Boxes', 9999)!
  const pieces = wholeNumber(form.get('pieces'), 'Pieces', 99999)!
  if (boxes + pieces < 1) throw bad('Enter the number of boxes or pieces')
  const dubaiKg = decimal(form.get('dubai_weight_kg'), 'Weight', 100000)
  const receivedOn = isoDate(form.get('received_on'))
  const rawGc = text(form.get('gc_code'))
  let customer: any = null
  let gc: string | null = null
  if (rawGc) {
    gc = cleanGc(rawGc)
    if (!gc) throw bad('GC customer code is not valid')
    customer = await findCustomer(admin, gc)
    if (!customer) throw new Fail(404, `Customer ${gc} was not found`)
    gc = customer.gc_code || gc
  }
  const label = customer ? text(customer.name) || gc! : text(form.get('customer_label'))
  if (!label) throw bad('GC customer code or customer name is required')
  if (label.length > 120) throw bad('Customer name must be at most 120 characters')

  let rate: number | null = null
  if (customer) {
    const r = await admin.from('cargo_customer_rates').select('sell_usd_per_kg').eq('directory_customer_id', customer.id).eq('item_type', type).maybeSingle()
    if (r.error) throw r.error
    if (r.data) rate = Number(r.data.sell_usd_per_kg)
  }
  if (rate === null) {
    const r = await admin.from('cargo_rate_card').select('sell_usd_per_kg,is_active').eq('item_type', type).maybeSingle()
    if (r.error) throw r.error
    if (r.data) rate = Number(r.data.sell_usd_per_kg)
  }

  const up = await uploadPhotos(admin, form, `cargo/${loadId}/dubai/${receivedOn}`, false)
  const { data, error } = await admin.rpc('cargo_receive_line', {
    p_load_id: loadId, p_customer_id: customer?.id ?? null, p_gc_code: gc, p_label: label, p_item_type: type,
    p_boxes: boxes, p_pieces: pieces, p_dubai_weight_kg: dubaiKg, p_received_on: receivedOn,
    p_photos: up.photos, p_rate_usd_per_kg: rate, p_actor: staff.id,
  })
  if (error) { if (up.paths.length) await admin.storage.from(BUCKET).remove(up.paths); throw error }
  const item = Array.isArray(data) ? data[0] : data
  if (!item?.id) { if (up.paths.length) await admin.storage.from(BUCKET).remove(up.paths); throw new Error('cargo_receive_line returned no row') }
  const receipt = { boxes, pieces, photos: up.paths.length }
  const note = await notifyCustomer(admin, item.directory_customer_id ?? null, `cargo:${item.id}:dubai:${crypto.randomUUID()}`, 'cargo_dubai_received',
    'کاڵاکانت لە دوبەی وەرگیران', `بار ${iso(load.load_code)} · ${iso(type)} · ${boxes} کارتۆن · ${pieces} دانە${up.paths.length ? ` · ${up.paths.length} وێنە` : ''}`)
  await audit(admin, staff, 'dubai_received', item.id, { load_id: loadId, gc_code: gc, item_type: type, boxes, pieces, photos: up.paths.length })
  return {
    item: itemOut(item, can), load: loadOut(load, can),
    customer: customer ? { id: customer.id, gc_code: gc, name: customer.name, whatsapp_phone: customer.whatsapp_phone || customer.phone || null, whatsapp_group_name: customer.whatsapp_group_name || null, has_account: Boolean(customer.auth_user_id) } : null,
    notification: note, whatsapp_text: whatsappText('dubai', load, item, receipt),
  }
}

async function erbilArrive(admin: any, staff: any, can: Caps, form: FormData) {
  if (!can.erbil) throw forbidden('Only Erbil warehouse staff can record arrivals')
  const id = uuid(form.get('item_id'), 'Line')
  const before = await getItem(admin, id)
  const weight = decimal(form.get('weight_kg'), 'Weight', 100000)
  if (weight === null && !before.weight_kg && !form.getAll('photos').some((x) => x instanceof File && x.size > 0)) throw bad('Enter the weight or add photos')
  const up = await uploadPhotos(admin, form, `cargo/${before.load_id}/erbil/${new Date().toISOString().slice(0, 10)}`, false)
  const { data, error } = await admin.rpc('cargo_erbil_arrival', { p_item_id: id, p_weight_kg: weight, p_photos: up.photos, p_actor: staff.id })
  if (error) { if (up.paths.length) await admin.storage.from(BUCKET).remove(up.paths); throw error }
  const item = Array.isArray(data) ? data[0] : data
  if (!item?.id) { if (up.paths.length) await admin.storage.from(BUCKET).remove(up.paths); throw new Error('cargo_erbil_arrival returned no row') }
  const load = await getLoad(admin, item.load_id)
  const fx = Number(load.fx_iqd_per_usd ?? 1680)
  const priced = item.weight_kg !== null && item.rate_usd_per_kg !== null && item.weight_kg !== undefined && item.rate_usd_per_kg !== undefined
  const note = await notifyCustomer(admin, item.directory_customer_id ?? null, `cargo:${item.id}:erbil`, 'cargo_erbil_arrived', 'کاڵاکانت گەیشتنە هەولێر',
    [`بار ${iso(load.load_code)} · ${iso(item.item_type)} · ${item.boxes} کارتۆن`, item.weight_kg !== null && item.weight_kg !== undefined ? iso(`${fmt(item.weight_kg)} kg`) : null,
      priced ? iso(`${fmt(item.amount_usd)}$ (${fmt(Math.round(Number(item.amount_usd) * fx))} IQD)`) : null].filter(Boolean).join(' · '))
  await audit(admin, staff, 'erbil_arrived', id, { weight_kg: weight, photos: up.paths.length })
  const shareItem = can.money ? item : { ...item, rate_usd_per_kg: null }
  return { item: itemOut(item, can), load: loadOut(load, can), notification: note, whatsapp_text: whatsappText('erbil', load, shareItem) }
}

async function updateItem(admin: any, staff: any, can: Caps, body: any) {
  const id = uuid(body.id, 'Line')
  const item = await getItem(admin, id)
  const load = await getLoad(admin, item.load_id)
  const patch: Record<string, unknown> = {}
  const need = (ok: boolean) => { if (!ok) throw forbidden() }
  const closed = load.status === 'closed'
  if (has(body, 'boxes') || has(body, 'pieces') || has(body, 'item_type') || has(body, 'customer_label') || has(body, 'dubai_weight_kg')) {
    need(can.dubai || can.rates)
    if (closed) throw new Fail(409, 'This load is closed. Reopen it first.')
    if (has(body, 'boxes')) patch.boxes = wholeNumber(body.boxes, 'Boxes', 9999)
    if (has(body, 'pieces')) patch.pieces = wholeNumber(body.pieces, 'Pieces', 99999)
    if (has(body, 'item_type')) patch.item_type = itemType(body.item_type)
    if (has(body, 'dubai_weight_kg')) patch.dubai_weight_kg = decimal(body.dubai_weight_kg, 'Weight', 100000)
    if (has(body, 'customer_label')) {
      if (item.directory_customer_id) throw bad('The name of a GC customer comes from the customer list')
      const l = shortText(body.customer_label, 'Customer name', 120); if (!l) throw bad('Customer name is required'); patch.customer_label = l
    }
  }
  if (has(body, 'weight_kg')) {
    need(can.erbil || can.rates)
    if (closed) throw new Fail(409, 'This load is closed. Reopen it first.')
    patch.weight_kg = decimal(body.weight_kg, 'Weight', 100000)
  }
  if (has(body, 'rate_usd_per_kg')) {
    need(can.rates)
    if (closed) throw new Fail(409, 'This load is closed. Reopen it first.')
    patch.rate_usd_per_kg = decimal(body.rate_usd_per_kg, 'Price per kg', 10000)
  }
  if (has(body, 'payment_status')) {
    need(can.money)
    const s = text(body.payment_status)
    if (!['unpaid', 'partial', 'paid'].includes(s)) throw bad('Payment status must be unpaid, partial or paid')
    patch.payment_status = s
  }
  if (has(body, 'delivery_driver') || has(body, 'delivered')) {
    need(can.deliver || can.rates)
    if (has(body, 'delivery_driver')) patch.delivery_driver = shortText(body.delivery_driver, 'Driver', 80)
    if (has(body, 'delivered')) patch.delivered_at = body.delivered === true ? (item.delivered_at || new Date().toISOString()) : null
  }
  if (has(body, 'notes')) patch.notes = shortText(body.notes, 'Notes', 1000)
  if (!Object.keys(patch).length) throw bad('Nothing to change')
  patch.updated_by = staff.id
  const { data, error } = await admin.from('cargo_load_items').update(patch).eq('id', id).select('*').single()
  if (error) throw error
  await audit(admin, staff, 'line_updated', id, { fields: Object.keys(patch).filter((k) => k !== 'updated_by') })
  return { item: itemOut(data, can) }
}

async function markDelivered(admin: any, staff: any, can: Caps, body: any) {
  if (!can.deliver && !can.rates) throw forbidden()
  const ids = Array.isArray(body.item_ids) ? [...new Set(body.item_ids.map((v: unknown) => uuid(v, 'Line')))] : []
  if (!ids.length || ids.length > 200) throw bad('Choose 1 to 200 lines')
  const driver = shortText(body.delivery_driver, 'Driver', 80)
  const { data: rows, error } = await admin.from('cargo_load_items').select('id,load_id,delivered_at,erbil_arrived_at').in('id', ids)
  if (error) throw error
  if ((rows ?? []).length !== ids.length) throw new Fail(404, 'Line not found')
  if ((rows ?? []).some((r: any) => !r.erbil_arrived_at)) throw new Fail(409, 'Goods must arrive in Erbil before delivery')
  const patch: Record<string, unknown> = { delivered_at: new Date().toISOString(), updated_by: staff.id }
  if (driver) patch.delivery_driver = driver
  const r = await admin.from('cargo_load_items').update(patch).in('id', ids).is('delivered_at', null).select('*')
  if (r.error) throw r.error
  const updated = r.data ?? []
  for (const item of updated) {
    await notifyCustomer(admin, item.directory_customer_id ?? null, `cargo:${item.id}:delivered`, 'cargo_delivered', 'کاڵاکانت گەیەندران',
      `${iso(item.item_type)} · ${item.boxes} کارتۆن${item.delivery_driver ? ` · ${iso(item.delivery_driver)}` : ''}`)
  }
  await audit(admin, staff, 'delivered', ids[0] as string, { count: updated.length, driver })
  return { delivered: updated.length, items: updated.map((i: any) => itemOut(i, can)) }
}

async function deleteItem(admin: any, staff: any, can: Caps, body: any) {
  const id = uuid(body.id, 'Line')
  const item = await getItem(admin, id)
  const load = await getLoad(admin, item.load_id)
  if (!((can.dubai && load.status === 'receiving') || (can.rates && load.status !== 'closed'))) throw forbidden('Lines can be removed while the load is receiving, or by a manager before it is closed')
  const { error } = await admin.from('cargo_load_items').delete().eq('id', id)
  if (error) throw error
  const paths = [...photoPaths(item.dubai_photos), ...photoPaths(item.erbil_photos)]
  if (paths.length) { const rm = await admin.storage.from(BUCKET).remove(paths); if (rm?.error) console.error('cargo-loads photo cleanup failed', rm.error.message) }
  await audit(admin, staff, 'line_deleted', id, { load_id: item.load_id, customer_label: item.customer_label, item_type: item.item_type })
  return { deleted: id }
}

async function saveRate(admin: any, staff: any, can: Caps, body: any) {
  if (!can.rates) throw forbidden('Only managers and accountants can change prices')
  const type = itemType(body.item_type)
  const sell = decimal(body.sell_usd_per_kg, 'Price per kg', 10000)
  const carrier = decimal(body.carrier_usd_per_kg, 'Carrier price per kg', 10000)
  if (sell === null) throw bad('Price per kg is required')
  const row: Record<string, unknown> = { item_type: type, sell_usd_per_kg: sell, carrier_usd_per_kg: carrier ?? 0, updated_by: staff.id }
  if (has(body, 'sort_order')) row.sort_order = wholeNumber(body.sort_order, 'Order', 9999, 100)
  if (has(body, 'is_active')) row.is_active = body.is_active !== false
  const { error } = await admin.from('cargo_rate_card').upsert(row, { onConflict: 'item_type' })
  if (error) throw error
  await audit(admin, staff, 'rate_saved', type, { sell_usd_per_kg: sell, carrier_usd_per_kg: carrier })
  return rates(admin, can)
}

async function saveCustomerRate(admin: any, staff: any, can: Caps, body: any) {
  if (!can.rates) throw forbidden('Only managers and accountants can change prices')
  const type = itemType(body.item_type)
  let customerId = text(body.directory_customer_id)
  if (!UUID.test(customerId)) {
    const gc = cleanGc(body.gc_code)
    if (!gc) throw bad('GC customer code is required')
    const c = await findCustomer(admin, gc)
    if (!c) throw new Fail(404, `Customer ${gc} was not found`)
    customerId = c.id
  }
  const sell = decimal(body.sell_usd_per_kg, 'Price per kg', 10000)
  if (sell === null) {
    const { error } = await admin.from('cargo_customer_rates').delete().eq('directory_customer_id', customerId).eq('item_type', type)
    if (error) throw error
  } else {
    const { error } = await admin.from('cargo_customer_rates').upsert({ directory_customer_id: customerId, item_type: type, sell_usd_per_kg: sell, updated_by: staff.id }, { onConflict: 'directory_customer_id,item_type' })
    if (error) throw error
  }
  await audit(admin, staff, 'customer_rate_saved', customerId, { item_type: type, sell_usd_per_kg: sell })
  return rates(admin, can)
}

// Fill in the price of lines that have none yet (for example after a new
// customer price), without touching prices someone already set.
async function applyRates(admin: any, staff: any, can: Caps, body: any) {
  if (!can.rates) throw forbidden('Only managers and accountants can change prices')
  const id = uuid(body.id, 'Load id')
  const load = await getLoad(admin, id)
  if (load.status === 'closed') throw new Fail(409, 'This load is closed. Reopen it first.')
  const { data: rows, error } = await admin.from('cargo_load_items').select('id,directory_customer_id,item_type,rate_usd_per_kg').eq('load_id', id).is('rate_usd_per_kg', null)
  if (error) throw error
  if (!(rows ?? []).length) return { updated: 0 }
  const card = new Map<string, number>((await rateCard(admin)).map((r: any) => [r.item_type, Number(r.sell_usd_per_kg)]))
  const ids = [...new Set((rows ?? []).map((r: any) => r.directory_customer_id).filter(Boolean))]
  const own = new Map<string, number>()
  if (ids.length) {
    const r = await admin.from('cargo_customer_rates').select('directory_customer_id,item_type,sell_usd_per_kg').in('directory_customer_id', ids)
    if (r.error) throw r.error
    for (const x of r.data ?? []) own.set(`${x.directory_customer_id}|${x.item_type}`, Number(x.sell_usd_per_kg))
  }
  let updated = 0
  for (const row of rows ?? []) {
    const rate = own.get(`${row.directory_customer_id}|${row.item_type}`) ?? card.get(row.item_type)
    if (rate === undefined) continue
    const u = await admin.from('cargo_load_items').update({ rate_usd_per_kg: rate, updated_by: staff.id }).eq('id', row.id).is('rate_usd_per_kg', null)
    if (u.error) throw u.error
    updated++
  }
  await audit(admin, staff, 'rates_applied', id, { updated })
  return { updated }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) })
  try {
    const { admin, staff, can } = await actor(req)
    const url = new URL(req.url)
    if (req.method === 'GET') {
      const view = text(url.searchParams.get('view')) || 'loads'
      if (view === 'loads') return json(req, { ok: true, can, ...(await listLoads(admin, can, url)) })
      if (view === 'load') return json(req, { ok: true, can, ...(await loadDetail(admin, can, uuid(url.searchParams.get('id'), 'Load id'))) })
      if (view === 'item') return json(req, { ok: true, can, ...(await itemDetail(admin, can, uuid(url.searchParams.get('id'), 'Line'))) })
      if (view === 'rates') return json(req, { ok: true, can, ...(await rates(admin, can)) })
      if (view === 'customer') return json(req, { ok: true, ...(await customerLookup(admin, can, url)) })
      throw bad('Unknown view')
    }
    if (req.method !== 'POST') throw new Fail(405, 'Method not allowed')
    const type = String(req.headers.get('content-type') || '').toLowerCase()
    if (type.startsWith('multipart/form-data')) {
      const form = await req.formData()
      const action = text(form.get('action'))
      if (action === 'dubai_receive') return json(req, { ok: true, ...(await dubaiReceive(admin, staff, can, form)) })
      if (action === 'erbil_arrive') return json(req, { ok: true, ...(await erbilArrive(admin, staff, can, form)) })
      throw bad('Unknown action')
    }
    let body: any
    try { body = await req.json() } catch { throw bad('Invalid JSON body') }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('Invalid JSON body')
    const action = text(body.action)
    const data = body.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : body
    if (action === 'create_load') return json(req, { ok: true, ...(await createLoad(admin, staff, can, data)) })
    if (action === 'update_load') return json(req, { ok: true, ...(await updateLoad(admin, staff, can, data)) })
    if (action === 'set_load_status') return json(req, { ok: true, ...(await setLoadStatus(admin, staff, can, data)) })
    if (action === 'update_item') return json(req, { ok: true, ...(await updateItem(admin, staff, can, data)) })
    if (action === 'mark_delivered') return json(req, { ok: true, ...(await markDelivered(admin, staff, can, data)) })
    if (action === 'delete_item') return json(req, { ok: true, ...(await deleteItem(admin, staff, can, data)) })
    if (action === 'save_rate') return json(req, { ok: true, ...(await saveRate(admin, staff, can, data)) })
    if (action === 'save_customer_rate') return json(req, { ok: true, ...(await saveCustomerRate(admin, staff, can, data)) })
    if (action === 'apply_rates') return json(req, { ok: true, ...(await applyRates(admin, staff, can, data)) })
    throw bad('Unknown action')
  } catch (e) {
    return failure(req, e)
  }
})
