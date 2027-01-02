import { validRate, parseRate, MARKET_SOURCE, MANUAL_SOURCE } from '../_shared/iqd-market.ts'
import { receiptCredits } from '../_shared/receipt-credits.ts'
import { assuredUser } from '../_shared/assured-user.ts'
/*
 * Globall Cloud — Loads (بار) API.
 *
 * Replaces the "barekra" workbook sheet and the per-customer WhatsApp photo
 * routine: goods are received at the origin into the open load (customer GC
 * code, type, boxes, pieces, photos, the scanned parcel tracking number), the
 * load is shipped, each customer's goods are photographed and weighed in
 * Erbil, priced by type and customer, and delivered. Every step can notify the
 * customer in the portal and produces a ready-to-send WhatsApp text.
 *
 * Routes (origin -> Erbil, mode):
 *   dubai  land, air, sea
 *   china  air, sea      all sea loads are billed per CBM, every other load per kg
 *   usa    air
 * Each route has its own price list, customer prices and load numbers.
 *
 * Gateway: verify_jwt = true. The caller is authenticated again in code
 * (getUser + active staff row + role) and the tables are service-role only.
 *
 * Access model
 *   money    super_admin, admin, accountant, finance: prices, amounts, profit
 *   rates    super_admin, admin, accountant: price list, customer prices,
 *            exchange rate, carrier prices, closing and reopening loads
 *   origins  where a role receives goods, opens and ships loads:
 *            super_admin, admin: every origin; warehouse_uae: dubai;
 *            warehouse_china: china; operations/warehouse: the origin of
 *            their branch, or every origin for branch "all"
 *   erbil    super_admin, admin, warehouse_erbil, and operations/warehouse
 *            staff of the Erbil branch (or of every branch): arrival, weight
 *   deliver  erbil staff, delivery, driver: hand goods over with a photo
 *            (marking delivered without a photo is a manager's correction)
 * Field roles never receive prices, amounts or profit.
 *
 * After the origin: Erbil scans each carton in (n of N cartons per line, the
 * first scan records transport arrival, carton completion is separate), the driver scans any carton of a
 * customer to see what is ready and photographs the hand-over, and finance
 * records payments: each line's payment status follows the customer's
 * payments oldest load first, cash goes into the Erbil cash book, a voided
 * payment is reversed there. The dashboard shows receipts per day, loads on
 * the way, what waits in Erbil and, for money roles, profit and debts.
 * A load or goods that the origin could not register are entered in Erbil by a
 * super admin or an admin, already arrived (erbil_register_load, _line;
 * erbil_check_labels tells which scanned courier labels are known).
 */
import { createClient } from 'npm:@supabase/supabase-js@2'

const ORIGINS = new Set(['https://globallcloud.com', 'https://globall-cloud.pages.dev'])
const ROLES = new Set(['super_admin','admin','accountant','finance','operations','warehouse','warehouse_uae','warehouse_china','warehouse_erbil','delivery','driver'])
const MONEY_ROLES = new Set(['super_admin','admin','accountant','finance'])
const RATE_ROLES = new Set(['super_admin','admin','accountant'])
const FIXED_BRANCH: Record<string, string> = { warehouse_uae: 'dubai', warehouse_china: 'china', warehouse_erbil: 'erbil' }
export const ROUTES: Record<string, string[]> = { dubai: ['land', 'air', 'sea'], china: ['air', 'sea'], usa: ['air'] }
const ALL_ORIGINS = Object.keys(ROUTES)
const ORIGIN_KU: Record<string, string> = { dubai: 'دوبەی', china: 'چین', usa: 'ئەمریکا' }
const MODE_KU: Record<string, string> = { land: '🚛 وشکانی', air: '✈️ ئاسمانی', sea: '🚢 دەریایی' }
const CARRIER_DEFAULT: Record<string, string> = { land: 'DARGUL', air: 'AIR CARGO', sea: 'SEA FREIGHT' }
// Dubai land loads keep the workbook's plain numbers (54, 55, ...); the other routes are numbered on their own.
const CODE_PREFIX: Record<string, string> = { 'dubai/air': 'DXB-AIR', 'dubai/sea': 'DXB-SEA', 'china/air': 'CN-AIR', 'china/sea': 'CN-SEA', 'usa/air': 'US-AIR' }
const TRACKING = /^[A-Z0-9][A-Z0-9._/-]{3,59}$/
const READ_METHODS = new Set(['barcode', 'ocr', 'manual'])
// Carton stickers (goods without a courier label) are kept in cargo_parcels too.
const STICKER_CARRIER = 'GLOBALL CLOUD'
const MAX_STICKERS = 300
const MAX_LABELS = 300 // Courier labels that Erbil scans for one save.
const YES = new Set(['1', 'true', 'on', 'yes'])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ITEM_TYPE = /^[A-Z0-9][A-Z0-9 .&/+-]{0,39}$/
const LOAD_CODE = /^[0-9A-Za-z][0-9A-Za-z+()/ -]{0,39}$/
const BUCKET = 'warehouse-receipts'
const SIGNED_URL_TTL = 60 * 60 * 6
const MAX_PHOTOS = 8 // One multipart request, never a thousand files in Edge memory.
const MAX_ORIGIN_PHOTOS = 1000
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
  extra: Record<string, unknown>
  constructor(status: number, message: string, extra: Record<string, unknown> = {}) { super(message); this.status = status; this.extra = extra }
}
const bad = (m: string) => new Fail(400, m)
const forbidden = (m = 'Permission required') => new Fail(403, m)

const cors = (req: Request) => ({
  'Access-Control-Allow-Origin': ORIGINS.has(req.headers.get('origin') || '') ? (req.headers.get('origin') || '') : 'https://globall-cloud.pages.dev',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-auth-token',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  // Browsers may reuse the approved preflight, never an authenticated reply.
  ...(req.method === 'OPTIONS' && ORIGINS.has(req.headers.get('origin') || '') ? { 'Access-Control-Max-Age': '600' } : {}),
  'Cache-Control': 'no-store',
  'Vary': 'Origin',
})
const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(req) } })
const text = (v: unknown) => String(v ?? '').trim()
const round2 = (n: number) => Math.round(n * 100) / 100
const has = (o: Record<string, unknown>, k: string) => Object.prototype.hasOwnProperty.call(o, k)

// Arabic-Indic and Persian digits (٣٧٠, ۳۷۰), as typed on Kurdish and Arabic keyboards.
const EASTERN_DIGITS = /[\u0660-\u0669\u06F0-\u06F9]/g
function cleanGc(v: unknown) {
  const s = text(v).normalize('NFKC').replace(EASTERN_DIGITS, (c) => String(c.charCodeAt(0) & 0xF))
    .toUpperCase().replace(/[–—−]/g, '-').replace(/\s+/g, '')
  if (!s) return null
  // The same code written loosely: GC370, GC_370, G.C-370, CG-370, GC-0370, 0370, ٣٧٠ → GC-370.
  const loose = /^(?:G[^A-Z0-9]{0,2}C|CG)?[^A-Z0-9]{0,3}0*([1-9]\d{0,7})$/.exec(s)
  if (loose) return 'GC-' + loose[1]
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
function decimal(v: unknown, label: string, max: number, places = 2) {
  if (v === null || v === undefined || text(v) === '') return null
  const n = Number(String(v).replace(',', '.'))
  if (!Number.isFinite(n) || n < 0 || n >= max) throw bad(`${label} must be a number from 0 to ${max}`)
  const f = 10 ** places
  return Math.round(n * f) / f
}
const rateInput = (v: unknown) => parseRate(typeof v === 'string' ? v.replace(',', '.') : v)
const cbmValue = (v: unknown, label = 'CBM') => decimal(v, label, 100000, 3)
// Intake adds this delivery to the line. A subsequent correction replaces
// its whole origin total. Neither is the billable measurement in Erbil.
function originWeight(value: unknown, optional = false) {
  if (optional && (value == null || (typeof value === 'string' && !value.trim()))) return null
  const raw = typeof value === 'string' || typeof value === 'number'
    ? String(value).trim().replace(EASTERN_DIGITS, c => String(c.charCodeAt(0) & 15)).replace(/[,٫]/, '.') : ''
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(raw) || !(Number(raw) > 0 && Number(raw) < 100000))
    throw bad('Invalid origin weight')
  return Number(raw)
}
// Invisible direction marks come along when a number is copied from a chat app.
const invisibleMark = (ch: string) => {
  const c = ch.codePointAt(0) ?? 0
  return (c >= 0x200B && c <= 0x200F) || (c >= 0x202A && c <= 0x202E) || (c >= 0x2060 && c <= 0x2069) || c === 0xFEFF
}
// Carrier barcodes: letters and digits, read from a scanner, the camera or typed
// (Kurdish keyboards type ٣٧٠ for 370).
export function trackingText(v: unknown) {
  return Array.from(text(v).slice(0, 200).normalize('NFKC'), (ch) => invisibleMark(ch) ? '' : ch).join('')
    .replace(EASTERN_DIGITS, (c) => String(c.charCodeAt(0) & 0xF)).toUpperCase().replace(/\s+/g, '').slice(0, 80)
}
export function cleanTracking(v: unknown) {
  const s = trackingText(v)
  if (!s) return null
  if (!TRACKING.test(s)) throw bad('Tracking number must be 4 to 60 letters or digits')
  return s
}
// A short free-text note on one line: control characters and direction overrides become spaces.
function oneLine(v: unknown, max: number) {
  const s = Array.from(String(v ?? '').slice(0, max * 2), (ch) => {
    const c = ch.codePointAt(0) ?? 0
    return c < 32 || c === 127 || invisibleMark(ch) ? ' ' : ch
  }).join('').replace(/\s+/g, ' ').trim()
  return s.slice(0, max) || null
}
export function route(originRaw: unknown, modeRaw: unknown) {
  const origin = text(originRaw).toLowerCase() || 'dubai'
  const mode = text(modeRaw).toLowerCase() || 'land'
  if (!ROUTES[origin]) throw bad('Origin must be dubai, china or usa')
  if (!ROUTES[origin].includes(mode)) throw bad(`${origin} loads go by ${ROUTES[origin].join(' or ')}`)
  return { origin, mode, billing_unit: mode === 'sea' ? 'cbm' : 'kg' }
}
// Rows written before routes existed are Dubai land loads billed per kg.
const originOf = (row: any) => String(row?.origin || 'dubai')
const modeOf = (row: any) => String(row?.mode || 'land')
const unitOf = (row: any) => String(row?.billing_unit || (modeOf(row) === 'sea' ? 'cbm' : 'kg'))
function uuid(v: unknown, label: string) {
  const s = text(v)
  if (!UUID.test(s)) throw bad(`${label} is required`)
  return s.toLowerCase()
}
const isReviewSession = (session: string | null) => session?.slice(14,18) === '8dba'
// The id a camera scan gives itself, kept in the activity log and the summary notice key.
function sessionId(v: unknown) {
  const s = text(v).toLowerCase()
  if (!s) return null
  if (!UUID.test(s)) throw bad('Scan session must be a UUID')
  return s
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
  return b === 'uae' ? 'dubai' : b === 'hawler' ? 'erbil' : b
}
export function caps(staff: any) {
  const role = String(staff?.role || '')
  const branch = branchOf(staff)
  const admin = role === 'super_admin' || role === 'admin'
  const yard = role === 'operations' || role === 'warehouse'
  const origins = admin ? [...ALL_ORIGINS]
    : role === 'warehouse_uae' ? ['dubai']
    : role === 'warehouse_china' ? ['china']
    : yard ? ALL_ORIGINS.filter((o) => branch === null || branch === o)
    : []
  const erbil = admin || role === 'warehouse_erbil' || (yard && (branch === null || branch === 'erbil'))
  const rates = RATE_ROLES.has(role)
  return {
    role, money: MONEY_ROLES.has(role), rates, origins, dubai: origins.includes('dubai'), erbil,
    deliver: erbil || role === 'delivery' || role === 'driver', manage: origins.length > 0 || rates,
    // Goods or a whole load that the origin did not register, entered in Erbil.
    register: admin,
  }
}
type Caps = ReturnType<typeof caps>
const atOrigin = (can: Caps, load: any) => can.origins.includes(originOf(load))

function failure(req: Request, e: unknown) {
  if (e instanceof Fail) return json(req, { error: e.message, ...e.extra }, e.status)
  const m = e && typeof e === 'object' ? String((e as any).message || '') : ''
  const code = e && typeof e === 'object' ? String((e as any).code || '') : ''
  if (/gc_forbidden/.test(m)) return json(req, { error: 'Forbidden' }, 403)
  if (/cargo_tracking_locked/.test(m)) return json(req, { error: 'This parcel is no longer eligible for correction.', code: 'tracking_locked' }, 409)
  if (/cargo_tracking_taken/.test(m)) return json(req, { error: 'This tracking number is unavailable.', code: 'tracking_taken' }, 409)
  if (/cargo_tracking_invalid/.test(m)) return json(req, { error: 'Invalid replacement number.', code: 'tracking_invalid' }, 400)
  if (/cargo_tracking_changed/.test(m)) return json(req, { error: 'Refresh the parcel list before continuing.', code: 'tracking_changed' }, 409)
  if (/gc_on_hold/.test(m)) return json(req,{error:'The customer requested storage in Erbil.',code:'on_hold'},409)
  if (/gc_pickup_only/.test(m)) return json(req,{error:'Erbil office pickup only.',code:'pickup_only'},409)
  if (/gc_choice_changed/.test(m)) return json(req,{error:'Check the current Erbil request before continuing.',code:'choice_changed'},409)
  if (/gc_receipt_required/.test(m)) return json(req,{error:'This line needs the customer receipt code.',code:'receipt_required'},409)
  if (/gc_manifest_invalid/.test(m)) return json(req, { error: 'Invalid receipt search', code:'manifest_invalid' }, 400)
  if (/gc_wrong_receipt_line/.test(m)) return json(req, { error: 'Not on the selected receipt line.', code:'wrong_receipt_line' }, 409)
  if (/gc_receipt_changed/.test(m)) return json(req, { error: 'Receipt selection changed.', code:'receipt_changed' }, 409)
  if (/gc_loading_incomplete/.test(m)) return json(req, { error: 'Verify all cartons before dispatch.', code:'loading_incomplete' }, 409)
  if (/gc_loading_changed/.test(m)) return json(req, { error: 'The load changed. Refresh the loading list.', code:'loading_changed' }, 409)
  if (/gc_loading_reason/.test(m)) return json(req, { error: 'Write the reason (5 to 500 characters).', code:'reason_required' }, 400)
  if (/gc_loading_invalid/.test(m)) return json(req, { error: 'Invalid loading scan', code:'loading_invalid' }, 400)
  if (/cargo_split_changed/.test(m)) return json(req, { error: 'Parcel counts changed. Reopen the line.', code: 'split_changed' }, 409)
  if (/cargo_photo_other/.test(m)) return json(req, { error: 'Photo tracking belongs to another line or customer', code: 'photo_other' }, 409)
  if (/cargo_photo_quantity/.test(m)) return json(req, { error: 'Check photo quantities and stickers', code: 'photo_quantity' }, 400)
  if (/cargo_photo_expired/.test(m)) return json(req, { error: 'Photo batch expired', code: 'photo_expired' }, 409)
  if (/cargo_photo_offset|cargo_photo_incomplete/.test(m)) return json(req, { error: 'Photo batch incomplete', code: 'photo_incomplete' }, 409)
  if (/cargo_photo_invalid/.test(m)) return json(req, { error: 'Invalid photo batch', code: 'photo_invalid' }, 400)
  if (/cargo_photo_mismatch|cargo_photo_changed|cargo_photo_item_missing/.test(m)) return json(req, { error: 'Photo batch changed', code: 'photo_changed' }, 409)
  if (/cargo_pack_changed/.test(m)) return json(req, { error: packingChanged().message, code: 'pack_changed' }, 409)
  if (/cargo_pack_invalid/.test(m)) return json(req, { error: 'Check the selected waybills.', code: 'pack_invalid' }, 400)
  if (/cargo_pack_customer/.test(m)) return json(req, { error: 'Check the customer code and status.', code: 'pack_customer' }, 409)
  if (/cargo_pack_departed/.test(m)) return json(req, { error: 'The load has left the warehouse.', code: 'pack_departed' }, 409)
  if (/cargo_pack_blocked|gc_blocked/.test(m)) return json(req, { error: 'Resolve the hold or damage report first.', code: 'pack_blocked' }, 409)
  if (/cargo_pack_retired/.test(m)) return json(req, { error: 'This label was cancelled when its carton was reopened.', code: 'pack_retired' }, 409)
  if (/cargo_packed_member/.test(m)) return json(req, { error: 'Reopen the carton before changing these parcels.', code: 'packed_member' }, 409)
  if (/cargo_scan_outer_label|cargo_packed_not_received/.test(m)) return json(req, { error: 'Scan the outer carton label in Erbil first.', code: 'outer_required' }, 409)
  if (/cargo_prealert_changed/.test(m)) return json(req, { error: 'The pre-alert changed. Review the parcel again.', code: 'prealert_changed' }, 409)
  if (/cargo_load_not_receiving/.test(m)) return json(req, { error: 'This load is no longer receiving goods. Open a new load.', code: 'load_not_receiving' }, 409)
  if (/cargo_parcel_duplicate/.test(m)) return json(req, { error: 'This parcel was already received.', code: 'duplicate_parcel' }, 409)
  if (/cargo_confirmation_changed|cargo_invalid_confirmation/.test(m)) return json(req, { error: 'The load or carton changed. Scan it again.', code: 'load_confirmation_changed' }, 409)
  if (/cargo_load_not_arrived/.test(m)) return json(req, { error: 'This load has not arrived in Erbil yet.', code: 'load_not_arrived' }, 409)
  if (/cargo_load_not_empty/.test(m)) return json(req, { error: 'This load already has goods, costs or requests.', code: 'load_not_empty' }, 409)
  if (/cargo_register_invalid/.test(m)) return json(req, { error: 'Check the cartons, weight and CBM.', code: 'register_invalid' }, 400)
  if (/cargo_register_weight/.test(m)) return json(req, { error: 'A weighed line takes a weighed addition, and a line without a weight takes none.', code: 'register_weight' }, 409)
  if (/cargo_register_changed/.test(m)) return json(req, { error: 'This line changed meanwhile. Reload and try again.', code: 'line_changed' }, 409)
  if (/cargo_goods_out/.test(m)) return json(req, { error: 'These goods are already out for delivery.', code: 'goods_out' }, 409)
  if (/cargo_load_closed/.test(m)) return json(req, { error: 'This load is closed.', code: 'load_closed' }, 409)
  if (/cargo_parcel_not_found/.test(m)) return json(req, { error: 'This code is not registered on any load.', code: 'parcel_not_found' }, 404)
  if (/cargo_load_not_shipped/.test(m)) return json(req, { error: 'This load has not left the origin yet.', code: 'load_not_shipped' }, 409)
  if (/cargo_not_arrived/.test(m)) return json(req, { error: 'Goods must arrive in Erbil before delivery', code: 'not_arrived' }, 409)
  if (/cargo_already_delivered/.test(m)) return json(req, { error: 'These goods were already delivered.', code: 'already_delivered' }, 409)
  if (/cargo_mixed_customers/.test(m)) return json(req, { error: 'Deliver one customer at a time', code: 'mixed_customers' }, 400)
  if (m === 'gc_period_locked') return json(req, { error: 'The cash book is closed for this period. No changes were saved.', code: 'period_locked' }, 409)
  if (m === 'cargo_market_rate_changed') return json(req, { error:'Reopen the account and check the exchange rate.', code:'payment_fx_changed' },409)
  if (m === 'cargo_payment_request_changed') return json(req, { error: 'A different payment was already saved from this form. Review the receipts.', code: 'payment_request_changed' }, 409)
  if (/cargo_payment_rate_required/.test(m)) return json(req, { error: 'Exchange rate is required for IQD', code: 'rate_required' }, 400)
  if (/cargo_payment_too_small/.test(m)) return json(req, { error: 'Enter the amount', code: 'amount_required' }, 400)
  if (/cargo_payment_not_found/.test(m)) return json(req, { error: 'Payment not found' }, 404)
  if (/cargo_payment_already_voided/.test(m)) return json(req, { error: 'This payment was already voided.', code: 'already_voided' }, 409)
  if (/cargo_prealert_limit/.test(m)) return json(req, { error: 'This customer already has 300 numbers waiting.', code: 'prealert_limit' }, 409)
  if (/cargo_prealert_count/.test(m)) return json(req, { error: 'Enter 1 to 50 tracking numbers at a time.', code: 'prealert_count' }, 400)
  if (/cargo_prealert_origin/.test(m)) return json(req, { error: 'Origin must be dubai, china or usa', code: 'prealert_origin' }, 400)
  if (/cargo_prealert_customer/.test(m)) return json(req, { error: 'This customer is not active.', code: 'prealert_customer' }, 409)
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
  const { data: userData, error: userError } = await assuredUser(req, authClient.auth.getUser())
  if (userError || !userData.user) throw new Fail(401, 'Unauthorized')
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  const { data: staff, error } = await admin.from('staff').select('id,full_name,role,branch,is_active').eq('id', userData.user.id).maybeSingle()
  if (error) throw error
  if (!staff?.is_active || !ROLES.has(String(staff.role))) throw new Fail(403, 'Forbidden')
  return { admin, staff, can: caps(staff) }
}

// ---------- shaping ----------
const physical = (r: any) => Number(r.physical_boxes ?? r.boxes ?? 0)
const lineQuantity = (r: any) => r.packed_parcels ? `${r.packed_parcels} پارسێل · ${physical(r) + Number(r.shared || 0)} کارتۆن`
  : Number(r.boxes) && Number(r.pieces) ? `${r.boxes} کارتۆن · ${r.pieces} دانە`
  : Number(r.boxes) || !Number(r.pieces) ? `${r.boxes} کارتۆن` : `${r.pieces} دانە`
// Writes return the original columns. Keep the read-side packaging counts
// when shaping notifications and responses, without editing the intake values.
function withPacking(item: any, line: any) {
  return line?.packed_parcels ? { ...item, packed_parcels: line.packed_parcels, packed_cartons: line.packed_cartons,
    physical_boxes: line.physical_boxes, shared: line.shared } : item
}
const HANDOVER_FIELDS = 'id,load_id,delivered_at,erbil_arrived_at,packed_parcels,packed_cartons,physical_boxes,shared,pending_packed'
function handoverLines(rows: any[]) {
  if (rows.some(r => r.pending_packed > 0)) throw new Fail(409, 'Scan the outer carton label in Erbil first.', { code: 'outer_required' })
  const byId = new Map(rows.map(r => [r.id,r]))
  return (i: any) => withPacking(i, byId.get(i.id))
}
const photoCount = (v: unknown) => Array.isArray(v) ? v.length : 0
export function itemOut(row: any, can: Caps) {
  const out: Record<string, unknown> = {
    id: row.id, load_id: row.load_id, directory_customer_id: row.directory_customer_id ?? null,
    gc_code: row.gc_code ?? null, customer_label: row.customer_label, item_type: row.item_type,
    ...(row.packed_parcels ? { packed_parcels: row.packed_parcels, packed_cartons: row.packed_cartons,
      shared_cartons: row.shared ?? 0, declared_boxes: row.boxes ?? 0 } : {}),
    boxes: physical(row), pieces: row.pieces ?? 0,
    dubai_weight_kg: row.dubai_weight_kg ?? null, weight_kg: row.weight_kg ?? null,
    cbm: row.cbm ?? null, billing_unit: unitOf(row),
    dubai_received_dates: row.dubai_received_dates ?? [],
    dubai_photo_count: photoCount(row.dubai_photos), erbil_photo_count: photoCount(row.erbil_photos),
    erbil_arrived_at: row.erbil_arrived_at ?? null, delivery_driver: row.delivery_driver ?? null,
    delivered_at: row.delivered_at ?? null, delivery_receiver: row.delivery_receiver ?? null,
    delivery_photo_count: photoCount(row.delivery_photos), payment_status: row.payment_status || 'unpaid',
    notes: row.notes ?? null, created_at: row.created_at ?? null, updated_at: row.updated_at ?? null,
    ...(row.registered_in_erbil ? { registered_in_erbil: true } : {}),
  }
  if (can.money) {
    out.rate_usd_per_kg = row.rate_usd_per_kg ?? null
    out.amount_usd = row.amount_usd ?? null
  }
  return out
}
// The transport timestamp and the per-line weigh-in are not proof that all
// cartons arrived. Unknown lines keep a 0/0 (or 98/98 plus unknowns) open.
function receiptState(expected: number, scanned: number, lines: number, complete: number) {
  if (expected > 0 && scanned === expected && lines > 0 && complete === lines) return 'complete'
  return scanned > 0 ? 'partial' : 'pending'
}

export function loadOut(row: any, can: Caps, totals?: any) {
  const out: Record<string, unknown> = {
    id: row.id, load_code: row.load_code, status: row.status, carrier_name: row.carrier_name,
    origin: originOf(row), mode: modeOf(row), billing_unit: unitOf(row),
    notes: row.notes ?? null, opened_at: row.opened_at, shipped_at: row.shipped_at ?? null,
    arrived_at: row.arrived_at ?? null, closed_at: row.closed_at ?? null,
    lines: totals?.lines ?? 0, customers: totals?.customers ?? 0, boxes: totals?.physical_boxes ?? totals?.boxes ?? 0, pieces: totals?.pieces ?? 0,
    ...(totals?.packed_cartons ? { packed_cartons: totals.packed_cartons, packed_parcels: totals.packed_parcels } : {}),
    dubai_weight_kg: Number(totals?.dubai_weight_kg ?? 0), weight_kg: Number(totals?.weight_kg ?? 0),
    cbm: Number(totals?.cbm ?? 0),
    arrived_lines: totals?.arrived_lines ?? 0, delivered_lines: totals?.delivered_lines ?? 0,
    ...(row.status === 'arrived' && totals?.work ? totals.work : {}),
    // What Erbil was told about a load that the origin did not register.
    ...(row.registered_in_erbil ? { registered_in_erbil: true, goods_dates: row.goods_dates ?? [], declared_cartons: row.declared_cartons ?? null,
      declared_weight_kg: row.declared_weight_kg ?? null, declared_cbm: row.declared_cbm ?? null } : {}),
  }
  if (totals && totals.cartons_expected !== undefined) {
    out.cartons_expected = totals.cartons_expected
    out.cartons_in_erbil = totals.cartons_in_erbil
    out.cartons_delivered = totals.cartons_delivered
    out.cartons_registered = totals.cartons_registered
    out.cartons_missing = Math.max(0, totals.cartons_expected - totals.cartons_in_erbil)
    out.carton_lines_complete = totals.carton_lines_complete
    out.carton_lines_unknown = totals.carton_lines_unknown
    out.receipt_status = receiptState(totals.cartons_expected, totals.cartons_in_erbil, totals.lines, totals.carton_lines_complete)
  }
  if (can.money) {
    out.fx_iqd_per_usd = Number(row.fx_iqd_per_usd ?? 1680)
    out.final_cost_usd = row.final_cost_usd == null ? null : Number(row.final_cost_usd)
    out.carrier_rates = row.carrier_rates ?? {}
    out.amount_usd = Number(totals?.amount_usd ?? 0)
    out.paid_lines = totals?.paid_lines ?? 0
  }
  return out
}

// The workbook's per-load summary: kg (or CBM for sea loads) per type ×
// carrier price, against what the customers pay, gives the load's profit.
export function loadSummary(load: any, items: any[], rateCard: any[], can: Caps) {
  const unit = unitOf(load)
  const carrierFor = (type: string) => {
    const amount = (raw: unknown) => (typeof raw === 'number' || (typeof raw === 'string' && raw.trim()))
      && Number.isFinite(Number(raw)) && Number(raw) >= 0 ? Number(raw) : null
    const own = amount(load?.carrier_rates?.[type])
    if (own !== null) return own
    const card = rateCard.find((r) => r.item_type === type)
    return amount(card?.carrier_usd_per_kg)
  }
  const byType = new Map<string, any>()
  for (const i of items) {
    const t = byType.get(i.item_type) ?? { item_type: i.item_type, lines: 0, boxes: 0, pieces: 0, weight_kg: 0, cbm: 0, amount_usd: 0, unweighed: 0, unpriced: 0 }
    t.lines++; t.boxes += Number(i.physical_boxes ?? i.boxes ?? 0); t.pieces += Number(i.pieces || 0)
    if (i.weight_kg !== null && i.weight_kg !== undefined) t.weight_kg = round2(t.weight_kg + Number(i.weight_kg))
    if (i.cbm !== null && i.cbm !== undefined) t.cbm = Math.round((t.cbm + Number(i.cbm)) * 1000) / 1000
    const measure = unit === 'cbm' ? i.cbm : i.weight_kg
    if (measure === null || measure === undefined) t.unweighed++
    if (i.rate_usd_per_kg === null || i.rate_usd_per_kg === undefined) t.unpriced++
    t.amount_usd = round2(t.amount_usd + Number(i.amount_usd || 0))
    byType.set(i.item_type, t)
  }
  const qty = (t: any) => unit === 'cbm' ? t.cbm : t.weight_kg
  const types = [...byType.values()].sort((a, b) => qty(b) - qty(a) || a.item_type.localeCompare(b.item_type))
  const fx = Number(load?.fx_iqd_per_usd ?? 1680)
  const total: Record<string, unknown> = {
    lines: items.length, customers: new Set(items.map((i) => i.directory_customer_id || String(i.customer_label || '').toUpperCase())).size,
    boxes: types.reduce((s, t) => s + t.boxes, 0), pieces: types.reduce((s, t) => s + t.pieces, 0),
    weight_kg: round2(types.reduce((s, t) => s + t.weight_kg, 0)),
    cbm: Math.round(types.reduce((s, t) => s + t.cbm, 0) * 1000) / 1000,
    billing_unit: unit,
    unweighed: types.reduce((s, t) => s + t.unweighed, 0),
  }
  if (!can.money) return { types: types.map(({ amount_usd, unpriced, ...t }) => t), total }
  let carrier = 0, amount = 0, missingCarrier = 0
  for (const t of types) {
    const rate = carrierFor(t.item_type)
    t.carrier_usd_per_kg = rate
    t.carrier_cost_usd = rate === null || t.unweighed ? null : round2(qty(t) * rate)
    t.profit_usd = t.carrier_cost_usd === null || t.unpriced ? null : round2(t.amount_usd - t.carrier_cost_usd)
    if (rate === null) missingCarrier++
    carrier += t.carrier_cost_usd ?? 0
    amount += t.amount_usd
  }
  if (load.final_cost_usd != null) carrier = Number(load.final_cost_usd)
  // Preserve the existing numeric dashboard contract for older devices, but
  // distinguish a carrier quote from a confirmed cost. Neither includes overhead.
  const unpriced = types.reduce((s, t) => s + t.unpriced, 0)
  const incomplete = !items.length || !!total.unweighed || unpriced || (load.final_cost_usd == null && missingCarrier)
  Object.assign(total, {
    margin_state: incomplete ? 'incomplete' : load.final_cost_usd == null ? 'estimated' : 'confirmed_cost',
    amount_usd: round2(amount), amount_iqd: Math.round(amount * fx), carrier_cost_usd: round2(carrier),
    profit_usd: round2(amount - carrier), profit_iqd: Math.round((amount - carrier) * fx),
    unpriced, missing_carrier_rates: load.final_cost_usd == null ? missingCarrier : 0,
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
const fmt3 = (n: unknown) => {
  const v = Number(n)
  return Number.isFinite(v) ? v.toLocaleString('en-US', { maximumFractionDigits: 3 }) : '-'
}
// The session count is separate from this customer's running total for this
// item type. Stored boxes describe intake, even after packing or reopening.
function scanTotal(item: any) {
  const cartons = physical(item) + Number(item.shared || 0)
  const units = [cartons && `${cartons} کارتۆن`, Number(item.pieces) && `${item.pieces} دانە`].filter(Boolean)
  return units.length ? ['کۆی ئەم جۆرە لەم بارەدا', ...units].join(' · ') : ''
}

export const routeLabel = (load: any) => `${MODE_KU[modeOf(load)]} · ${ORIGIN_KU[originOf(load)]} ← هەولێر`
export function whatsappText(stage: 'dubai' | 'erbil' | 'delivered', load: any, item: any, receipt: { boxes?: number, pieces?: number, photos?: number, tracking?: string | null, parcels?: number, first?: boolean, lineTotals?: boolean } = {}) {
  const who = [item.gc_code, item.customer_label && item.customer_label !== item.gc_code ? item.customer_label : null].filter(Boolean).join(' · ')
  const head = `Globall Cloud | ${who}`
  // Photo batches may be replayed after a mix change or another receipt.
  // A split is an edit to the line, never a second delivery of that line.
  if (stage === 'dubai' && receipt.lineTotals) return [head,
    receipt.parcels ? `✅ ${receipt.parcels} پارسێلت لە ${ORIGIN_KU[originOf(load)]} وەرگیران · بار ${iso(load.load_code)}`
      : `ژمارەکان نوێ کرانەوە · بار ${iso(load.load_code)}`,
    routeLabel(load), `جۆر: ${iso(item.item_type)}`,
    `کۆی ئەم جۆرە لەم بارەدا · کارتۆن: ${item.boxes} · دانە: ${item.pieces}`,
    receipt.tracking ? `تراکینگ: ${iso(receipt.tracking)}` : null,
    receipt.photos ? `${receipt.photos} وێنە` : null].filter(Boolean).join('\n')
  // A camera scan of many parcels: how many came in now, and what the line holds in all.
  if (stage === 'dubai' && receipt.parcels) return [head, `✅ ${receipt.parcels} پارسێلت لە ${ORIGIN_KU[originOf(load)]} وەرگیران · بار ${iso(load.load_code)}`, routeLabel(load), `جۆر: ${iso(item.item_type)}`,
    scanTotal(item)].filter(Boolean).join('\n')
  if (stage === 'dubai') return [head, `✅ کاڵاکانت لە ${ORIGIN_KU[originOf(load)]} وەرگیران · بار ${iso(load.load_code)}`, routeLabel(load), `جۆر: ${iso(item.item_type)}`,
    `کارتۆن: ${receipt.boxes ?? item.boxes} · دانە: ${receipt.pieces ?? item.pieces}`,
    receipt.tracking ? `تراکینگ: ${iso(receipt.tracking)}` : null,
    receipt.photos ? `${receipt.photos} وێنە` : null].filter(Boolean).join('\n')
  const units = [Number(item.boxes) || !Number(item.pieces) ? `کارتۆن: ${item.boxes}` : null,
    Number(item.pieces) ? `دانە: ${item.pieces}` : null].filter(Boolean).join(' · ')
  if (stage === 'erbil') {
    const fx = Number(load.fx_iqd_per_usd ?? 1680)
    const amount = Number(item.amount_usd)
    const cbm = unitOf(item.billing_unit ? item : load) === 'cbm'
    const qty = cbm ? item.cbm : item.weight_kg
    const u = cbm ? 'CBM' : 'kg'
    const priced = qty !== null && qty !== undefined && item.rate_usd_per_kg !== null && item.rate_usd_per_kg !== undefined
    return [head, `${receipt.first ? 'کاڵاکانت گەیشتنە کۆگای هەولێر' : '📦 وردەکاریی کاڵاکەت لە کۆگای هەولێر نوێ کرایەوە'} · بار ${iso(load.load_code)}`,
      `جۆر: ${iso(item.item_type)} · ${units}`,
      item.weight_kg !== null && item.weight_kg !== undefined ? `کێش: ${iso(fmt(item.weight_kg) + ' kg')}` : null,
      cbm && item.cbm !== null && item.cbm !== undefined ? `قەبارە: ${iso(fmt3(item.cbm) + ' CBM')}` : null,
      priced ? `نرخ: ${iso(`${cbm ? fmt3(qty) : fmt(qty)} ${u} × ${fmt(item.rate_usd_per_kg)}$ = ${fmt(amount)}$`)}` : null,
      priced ? `بە دینار: ${iso(fmt(Math.round(amount * fx)) + ' IQD')}` : null].filter(Boolean).join('\n')
  }
  return [head, `🚚 کاڵاکانت گەیەندران · بار ${iso(load.load_code)}`, `جۆر: ${iso(item.item_type)} · ${units}`,
    item.delivery_driver ? `شۆفێر: ${item.delivery_driver}` : null].filter(Boolean).join('\n')
}

// ---------- data access ----------
async function getLoad(admin: any, id: string) {
  const { data, error } = await admin.from('cargo_loads').select('*').eq('id', id).maybeSingle()
  if (error) throw error
  if (!data) throw new Fail(404, 'Load not found')
  return data
}
async function getItem(admin: any, id: string, fields = '*') {
  const { data, error } = await admin.from('gc_erbil_receipt_lines').select(fields).eq('id', id).maybeSingle()
  if (error) throw error
  if (!data) throw new Fail(404, 'Line not found')
  return data
}
async function rateCard(admin: any, origin: string, mode: string, namesOnly = false) {
  const { data, error } = await admin.from('cargo_rate_card').select(namesOnly ? 'item_type,is_active' : '*').eq('origin', origin).eq('mode', mode).order('sort_order').order('item_type')
  if (error) throw error
  return data ?? []
}
const CUSTOMER_COLUMNS = 'id,gc_code,normalized_gc_code,code,name,whatsapp_phone,phone,whatsapp_group_name,auth_user_id,is_active'
async function findCustomer(admin: any, gc: string) {
  const { data, error } = await admin.from('customer_directory')
    .select(CUSTOMER_COLUMNS)
    .or(`gc_code.eq.${gc},normalized_gc_code.eq.${gc},code.eq.${gc}`).limit(1)
  if (error) throw error
  return (data ?? [])[0] ?? null
}
async function customerById(admin: any, id: string) {
  const { data, error } = await admin.from('customer_directory').select(CUSTOMER_COLUMNS).eq('id', id).maybeSingle()
  if (error) throw error
  return data ?? null
}
async function signPaths(admin: any, paths: string[], lifetime = SIGNED_URL_TTL) {
  if (!paths.length) return new Map<string, string>()
  const out = new Map<string, string>()
  for (const part of chunks(paths, 100)) {
    const { data, error } = await admin.storage.from(BUCKET).createSignedUrls(part, lifetime)
    if (error) throw error
    for (const r of data ?? []) if (r?.path && r?.signedUrl) out.set(r.path, r.signedUrl)
  }
  return out
}
const photoPaths = (v: unknown) => (Array.isArray(v) ? v : []).map((p: any) => typeof p === 'string' ? p : text(p?.path)).filter(Boolean)

function checkedPhotos(form: FormData, required: boolean) {
  const files = form.getAll('photos').filter((x): x is File => x instanceof File && x.size > 0)
  if (required && !files.length) throw bad('At least one photo is required')
  if (files.length > MAX_PHOTOS) throw bad(`At most ${MAX_PHOTOS} photos at a time`)
  const types = files.map(photoMimeType)
  if (types.some((t) => !t)) throw bad('Unsupported photo type. Use JPEG, PNG, WebP or HEIC/HEIF images.')
  if (files.some((f) => f.size > MAX_PHOTO_BYTES)) throw bad('Each photo must be 12 MB or smaller')
  if (files.reduce((s, f) => s + f.size, 0) > MAX_TOTAL_PHOTO_BYTES) throw bad('All photos together must be 48 MB or smaller')
  return { files, types }
}
async function uploadPhotos(admin: any, form: FormData, prefix: string, required: boolean) {
  const { files, types } = checkedPhotos(form, required)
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

async function notifyCustomer(admin: any, customerId: string | null, eventKey: string, kind: string, title: string, body: string,
  reviewedAccount?: string | null) {
  if (!customerId) return { linked: false, queued: false }
  try {
    const { data: c, error } = await admin.from('customer_directory').select('auth_user_id,is_active').eq('id', customerId).maybeSingle()
    if (error) throw error
    if (reviewedAccount !== undefined && (!c || c.is_active === false || (c.auth_user_id ?? null) !== reviewedAccount))
      throw scanChanged()
    if (!c?.auth_user_id) return { linked: false, queued: false }
    const r = await admin.from('customer_notifications').upsert(
      { customer_user_id: c.auth_user_id, kind, event_key: eventKey, title, body, action_url: '/#cargo' },
      { onConflict: 'customer_user_id,event_key', ignoreDuplicates: true })
    if (r.error) throw r.error
    return { linked: true, queued: true }
  } catch (e) {
    if (e instanceof Fail) throw e
    console.error('cargo-loads notify failed', e instanceof Error ? e.message : String((e as any)?.message || e))
    return { linked: true, queued: false }
  }
}

// Everyone with goods in a load is told once when it leaves, however many lines they have. Taking the departure
// back takes the notice back, so the real departure is told again. Neither can stop the load.
const departureKey = (id: string) => `cargo-load:${id}:shipped`
async function notifyDeparture(admin: any, load: any) {
  try {
    const customers = new Set<string>()
    for (let from = 0; ; from += 1000) {
      const { data, error } = await admin.from('cargo_load_items').select('id,directory_customer_id').eq('load_id', load.id)
        .not('directory_customer_id', 'is', null).order('id').range(from, from + 999)
      if (error) throw error
      for (const line of data || []) customers.add(String(line.directory_customer_id))
      if ((data || []).length < 1000) break
    }
    const accounts = new Set<string>()
    const ids = [...customers]
    for (let from = 0; from < ids.length; from += 100) {
      const { data, error } = await admin.from('customer_directory').select('auth_user_id')
        .in('id', ids.slice(from, from + 100)).eq('is_active', true).not('auth_user_id', 'is', null)
      if (error) throw error
      for (const customer of data || []) accounts.add(String(customer.auth_user_id))
    }
    if (!accounts.size) return 0
    const { error } = await admin.from('customer_notifications').upsert([...accounts].map((user) => ({
      customer_user_id: user, kind: 'cargo_shipped', event_key: departureKey(load.id), action_url: `/#load/${load.id}`,
      title: `بارەکەت لە ${ORIGIN_KU[originOf(load)]} بەڕێکەوت`, body: `بار ${iso(load.load_code)}`,
    })), { onConflict: 'customer_user_id,event_key', ignoreDuplicates: true })
    if (error) throw error
    return accounts.size
  } catch (e) {
    console.error('cargo-loads departure notice failed', e instanceof Error ? e.message : String((e as any)?.message || e))
    return 0
  }
}

async function audit(admin: any, staff: any, action: string, entityId: string, details: Record<string, unknown>) {
  const r = await admin.from('staff_activity_log').insert({ staff_id: staff.id, staff_name: staff.full_name, action: `cargo.${action}`, target_id: String(entityId), details: JSON.stringify(details) })
  if (r?.error) console.error('cargo-loads audit failed', r.error.message)
}

// ---------- reads ----------
// A weighed line is not necessarily ready. The Erbil desk groups all lines
// of the same customer before checking scans, holds and driver custody.
// Read only aggregate counts here, in parallel with the regular load totals.
const workFields = ['ready_lines', 'decision_lines', 'held_lines', 'assigned_lines', 'review_lines'] as const
const emptyWork = (value: number | null) => Object.fromEntries(workFields.map(k => [k, value]))
async function handoverCounts(admin: any, ids: string[]) {
  const byLoad = new Map<string, any>()
  if (!ids.length) return byLoad
  try {
    const rows = await reportRows(() => admin.from('gc_erbil_handover_totals_v1')
      .select('load_id,' + workFields.join(','), { count:'exact' }).in('load_id',ids), 'load_id')
    for (const row of rows) {
      if (!workFields.every(k => Number.isSafeInteger(row[k]) && row[k] >= 0)) throw new Error('Invalid counts')
      byLoad.set(row.load_id, Object.fromEntries(workFields.map(k => [k,row[k]])))
    }
  } catch {
    // A missed read must neither authorise a handover nor hide the loads.
    console.warn('Erbil handover counts unavailable')
    for (const id of ids) byLoad.set(id, emptyWork(null))
  }
  return byLoad
}

// Limit both URL size and response size. An empty load can legitimately
// have no totals row, but a truncated response must never look empty.
async function totalsByLoad(admin: any, loads: any[]) {
  const totals = new Map<string, any>()
  const arrived = new Set(loads.filter(l => l.status === 'arrived').map(l => l.id))
  for (const part of chunks(loads.map(l => l.id), 80)) {
    const [rows, work] = await Promise.all([
      reportRows(() => admin.from('gc_erbil_load_totals')
        .select('*', { count: 'exact' }).in('load_id', part), 'load_id'),
      handoverCounts(admin, part.filter(id => arrived.has(id))),
    ])
    for (const id of part) if (arrived.has(id)) totals.set(id, { work: emptyWork(0) })
    for (const row of rows) {
      if (!arrived.has(row.load_id)) { totals.set(String(row.load_id), row); continue }
      const counts = work.get(row.load_id) ?? emptyWork(0)
      // Refuse to display a count that raced another receipt or release.
      const remaining = Number(row.arrived_lines) - Number(row.delivered_lines)
      const known = workFields.reduce((n,k) => n + counts[k], 0)
      const consistent = Number.isSafeInteger(remaining) && counts.ready_lines <= remaining &&
        known >= remaining && known <= Number(row.lines) - Number(row.delivered_lines)
      totals.set(String(row.load_id), { ...row, work: consistent ? counts : emptyWork(null) })
    }
  }
  return totals
}

// One authoritative rate for new work. Never read a previous shipment to
// decide today's price. Keep a rate outage from hiding existing shipments.
async function activeConversion(admin: any) {
  const {data,error} = await admin.from('exchange_rates')
    .select('id,rate,usd_to_iqd,source,market_checked_at,market_set_at')
    .eq('base_currency','USD').eq('quote_currency','IQD').eq('is_active',true).limit(2)
  if (error) throw error
  if (!Array.isArray(data) || data.length !== 1) return null
  const row = data[0], value = Number(row.rate)
  if (!row.id || !validRate(value) || value !== Number(row.usd_to_iqd) ||
      ![MARKET_SOURCE,MANUAL_SOURCE].includes(row.source)) return null
  return {id: row.id, rate: value, source: row.source, checked_at: row.market_checked_at, set_at: row.market_set_at}
}
async function conversionForDisplay(admin: any) {
  try { return await activeConversion(admin) } catch { return null }
}

async function listLoads(admin: any, can: Caps, url: URL) {
  const status = text(url.searchParams.get('status'))
  const origin = text(url.searchParams.get('origin')).toLowerCase()
  const mode = text(url.searchParams.get('mode')).toLowerCase()
  const offset = Number(url.searchParams.get('offset') || 0)
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 2147483447) throw bad('Invalid load offset')
  let q = admin.from('cargo_loads').select('*', { count: 'exact' }).order('opened_at', { ascending: false }).order('id')
  if (status && STATUS_FLOW[status]) q = q.eq('status', status)
  if (origin && ROUTES[origin]) q = q.eq('origin', origin)
  if (mode && ['land', 'air', 'sea'].includes(mode)) q = q.eq('mode', mode)
  const { data: loads, count, error } = await q.range(offset, offset + 199)
  if (error) throw error
  if (!Array.isArray(loads) || !Number.isSafeInteger(count) || count < offset + loads.length || (!loads.length && offset < count)) {
    throw new Fail(503, 'Load list changed. Refresh and try again.')
  }
  const [totals, current] = await Promise.all([
    totalsByLoad(admin, loads), can.money && offset===0 ? conversionForDisplay(admin) : null,
  ])
  return { loads: loads.map((l: any) => loadOut(l, can, totals.get(String(l.id)))), routes: ROUTES, total_loads: count,
    ...(can.money && offset===0 ? {market_fx:current} : {}) }
}

// The stock screen reads active loads for one origin, independent of the
// recent-load list. Bound both the IN clause and each response. Finish the
// current batch of lines before advancing to the next batch of loads.
async function warehouseStock(admin: any, can: Caps, url: URL) {
  const p = url.searchParams
  const place = text(p.get('place')), erbil = place === 'erbil'
  const origin = erbil ? text(p.get('origin')) : place
  if (!has(ROUTES, origin) || (!erbil && p.has('origin') && p.get('origin') !== place)) throw bad('Invalid warehouse or origin')
  const after = p.has('after') ? uuid(p.get('after'), 'Load cursor') : ''
  const line = p.has('line') ? uuid(p.get('line'), 'Line cursor') : ''
  const loadSize = 40, lineSize = 500
  let query = admin.from('cargo_loads').select('id,load_code,status,origin,mode,billing_unit,opened_at,shipped_at,arrived_at')
    .eq('origin', origin).in('status', erbil ? ['shipped','arrived'] : ['receiving'])
  if (after) query = query.gt('id', after)
  const batch = await query.order('id').range(0, loadSize)
  if (batch.error) throw batch.error
  if (!Array.isArray(batch.data)) throw new Error('Missing warehouse loads')
  const loads = batch.data.slice(0, loadSize)
  const ids = loads.map((l: any) => l.id)
  const totals = new Map<string, any>()
  const items: any[] = []
  let next = batch.data.length > loadSize ? { after: ids[ids.length - 1], line: '' } : null
  if (loads.length) {
    const fields = 'id,load_id,directory_customer_id,gc_code,customer_label,item_type,physical_boxes,pieces,weight_kg,dubai_weight_kg,cbm,shared'
      + (erbil ? ',scanned,delivered,expected,erbil_arrived_at,delivered_at,' + (can.money ? 'payment_status' : 'erbil_photos')
        : ',dubai_received_dates,created_at,dubai_photos')
    // A local carrier can hold a line before final delivery. Exclude it at
    // the database, before paging, without changing receipt history.
    let rows = admin.from(erbil ? 'gc_erbil_stock_lines' : 'gc_erbil_receipt_lines').select(fields).in('load_id', ids)
    if (erbil) rows = rows.gt('scanned', 0).is('delivered_at', null)
    if (line) rows = rows.gt('id', line)
    // The totals view counts a mixed carton once, even if its anchor line
    // has already been handed over. Per-line progress counts it on each line.
    const [lines, counts] = await Promise.all([
      rows.order('id').range(0, lineSize),
      erbil ? admin.from('gc_erbil_stock_totals')
        .select('load_id,lines,cartons_expected,cartons_in_erbil,stock_cartons,carton_lines_complete,carton_lines_unknown')
        .in('load_id', ids) : { data: [] },
    ])
    if (lines.error || counts.error) throw lines.error || counts.error
    if (!Array.isArray(lines.data) || !Array.isArray(counts.data)) throw new Error('Missing warehouse stock')
    for (const t of counts.data) {
      if (!Number.isSafeInteger(t.stock_cartons) || t.stock_cartons < 0) throw new Error('Missing warehouse counts')
      totals.set(t.load_id, t)
    }
    if (lines.data.length > lineSize) next = { after, line: lines.data[lineSize - 1].id }
    for (const r of lines.data.slice(0, lineSize)) {
      if (erbil && (r.delivered_at || Number(r.scanned) <= Number(r.delivered))) continue
      if (erbil && !totals.has(r.load_id)) throw new Error('Missing warehouse counts')
      items.push({
        id: r.id, load_id: r.load_id, directory_customer_id: r.directory_customer_id, gc_code: r.gc_code,
        customer_label: r.customer_label, item_type: r.item_type, boxes: physical(r), pieces: r.pieces,
        weight_kg: r.weight_kg, dubai_weight_kg: r.dubai_weight_kg, cbm: r.cbm, shared_cartons: r.shared,
        ...(erbil ? {
          cartons_expected: r.expected, cartons_in_erbil: r.scanned, cartons_delivered: r.delivered,
          erbil_arrived_at: r.erbil_arrived_at,
          ...(can.money ? { payment_status: r.payment_status } : { erbil_photo_count: photoCount(r.erbil_photos) }),
        } : { received_at: r.dubai_received_dates?.at(-1) || r.created_at, dubai_photo_count: photoCount(r.dubai_photos) }),
      })
    }
  }
  let hasDispatched = false
  if (!erbil && !items.length && !next && !after && !line) {
    const past = await admin.from('cargo_loads').select('id').eq('origin', origin).in('status', ['shipped','arrived','closed']).limit(1)
    if (past.error) throw past.error
    hasDispatched = !!past.data?.length
  }
  return { place, origin, next, has_dispatched: hasDispatched, items, loads: loads.map((l: any) => {
    const t = totals.get(l.id)
    return {
      id: l.id, load_code: l.load_code, status: l.status, origin: l.origin, mode: modeOf(l), billing_unit: unitOf(l),
      opened_at: l.opened_at, shipped_at: l.shipped_at, arrived_at: l.arrived_at,
      ...(t ? {
        stock_cartons: t.stock_cartons,
        cartons_expected: t.cartons_expected, cartons_in_erbil: t.cartons_in_erbil, carton_lines_unknown: t.carton_lines_unknown,
        receipt_status: receiptState(t.cartons_expected, t.cartons_in_erbil, t.lines, t.carton_lines_complete),
      } : {}),
    }
  }) }
}

// No personal contact fields leave this check. Intake staff see only what
// still needs to be supplied by a directory operator.
async function contactChecks(admin: any, rows: any[]) {
  const checks = new Map<string, { needs_phone: boolean, needs_portal: boolean }>()
  const ids = [...new Set(rows.filter(r => !r.delivered_at && r.directory_customer_id).map(r => String(r.directory_customer_id)))]
  for (const part of chunks(ids,80)) {
    const rows = await reportRows(() => admin.from('customer_directory')
      .select('id,phone,phone2,whatsapp_phone,auth_user_id', { count:'exact' }).in('id',part))
    for (const c of rows) checks.set(c.id, {
      needs_phone: ![c.phone,c.phone2,c.whatsapp_phone].some(val => text(val)),
      needs_portal: !c.auth_user_id,
    })
  }
  return checks
}

const handoverStages = ['assigned','held','incomplete','blocked','manual','decision','ready']
async function lineStages(admin: any, lines: any[], loadId?: string) {
  const stages = new Map<string,string>()
  const pending = lines.filter(i => !i.delivered_at && i.erbil_arrived_at)
  // Limit the scope by load even for a delivery across several arrivals.
  // Filtering by the requested ids in the query still checks the full group.
  const columns = 'item_id,items,load_id,stage'
  const read = (loadIds: string[], ids?: string[]) => reportRows(() => {
    const query = admin.from('gc_erbil_handover_batches_v1').select(columns,{count:'exact'}).in('load_id',loadIds)
    return ids ? query.overlaps('items',ids) : query
  },'item_id')
  const pages = loadId ? [await read([loadId])] : await Promise.all(chunks(pending,40).map(group =>
    read([...new Set(group.map(i=>String(i.load_id)))], group.map(i=>String(i.id)))))
  for (const groups of pages) for (const g of groups) {
    if (!Array.isArray(g.items) || !handoverStages.includes(g.stage)) throw new Fail(503,'Check the Erbil handover list.')
    for (const id of g.items) {
      if (stages.has(id) && stages.get(id)!==g.stage) throw new Fail(409,'Refresh the Erbil request.',{code:'choice_changed'})
      stages.set(id,g.stage)
    }
  }
  return stages
}

// Preserve documented manual, no-label receipts and walk-in handovers.
// A missing check, an active courier or a partial batch is never a release.
function canHandOver(stage?: string) {
  return stage==='ready' || stage==='decision' || stage==='manual'
}
async function checkHandOver(admin: any, rows: any[]) {
  const stages = await lineStages(admin,rows)
  for (const row of rows) {
    if (row.delivered_at) continue
    const stage = stages.get(row.id)
    if (stage==='held') throw new Fail(409,'On hold in Erbil.',{code:'on_hold'})
    if (!canHandOver(stage)) throw new Fail(409,'Check all cartons and the Erbil handover status.',{code:'handover_pending'})
  }
}

async function loadDetail(admin: any, can: Caps, id: string) {
  const load = await getLoad(admin, id)
  const contactsAllowed = load.status !== 'closed' && (can.erbil || can.origins.includes(originOf(load)))
  // No per-customer round trip. A temporary directory problem should not
  // prevent receipt. Unavailable checks use an explicit unknown value.
  const lines = reportRows(() => admin.from('gc_erbil_receipt_lines').select('*',{count:'exact'})
    .eq('load_id',id).order('customer_label').order('item_type'))
  const [rows,card,stages,contacts] = await Promise.all([
    lines, can.money ? rateCard(admin,originOf(load),modeOf(load)) : [],
    load.status==='arrived' ? lineStages(admin,[],id).catch(()=>null) : null,
    contactsAllowed ? lines.then(r=>contactChecks(admin,r)).catch(()=>null) : null,
  ])
  const summary = loadSummary(load, rows, card, can)
  const sum = (key: string) => rows.reduce((n, r) => n + Number(r[key] ?? 0), 0)
  const totals = { cartons_expected: sum('expected') - sum('shared'), cartons_registered: sum('registered') - sum('shared'),
    cartons_in_erbil: sum('scanned') - sum('shared_scanned'), cartons_delivered: sum('delivered') - sum('shared_delivered'),
    packed_parcels: sum('packed_parcels'), packed_cartons: sum('packed_cartons') - sum('shared'),
    carton_lines_complete: rows.filter(r => r.expected > 0 && r.expected === r.scanned).length,
    carton_lines_unknown: rows.filter(r => r.expected === 0).length,
    lines: summary.total.lines, customers: summary.total.customers, boxes: summary.total.boxes, pieces: summary.total.pieces,
    weight_kg: summary.total.weight_kg, cbm: summary.total.cbm, amount_usd: (summary.total as any).amount_usd ?? 0,
    arrived_lines: rows.filter((r) => r.erbil_arrived_at).length, delivered_lines: rows.filter((r) => r.delivered_at).length,
    paid_lines: rows.filter((r) => r.payment_status === 'paid').length,
    dubai_weight_kg: round2(rows.reduce((s, r) => s + Number(r.dubai_weight_kg || 0), 0)) }
  return { load: loadOut(load, can, totals), items: rows.map((r) => ({
    ...itemOut(r, can), cartons_expected: r.expected, cartons_registered: r.registered,
    cartons_in_erbil: r.scanned, cartons_delivered: r.delivered,
    ...(contactsAllowed && r.directory_customer_id && !r.delivered_at
      ? { contact_check: contacts?.get(r.directory_customer_id) ?? null } : {}),
    ...(load.status==='arrived' && !r.delivered_at
      ? { handover_stage: stages?.get(r.id) ?? (stages && !r.erbil_arrived_at ? 'incomplete' : 'unknown') } : {}),
  })), summary }
}

type PhotoLink = { tracking: string, booked: boolean }
type PhotoMap = Record<string, PhotoLink>
async function photoWaybills(admin: any, id: string): Promise<PhotoMap> {
  const { data, error } = await admin.rpc('cargo_photo_waybills_v1', { p_item_id: id })
  if (error || !data || typeof data !== 'object' || Array.isArray(data)) throw error || new Error('Photo batch changed')
  return data
}

// Return metadata in the same order as successfully signed images. Preserve
// the original index for edits, even if Storage could not sign one of them.
function galleryLinks(paths: string[], signed: Map<string,string>, map: PhotoMap) {
  return paths.flatMap((path, index) => signed.has(path) ? [{
    index, tracking: map[path]?.tracking ?? null, booked: map[path]?.booked === true,
  }] : [])
}

function photoCode(value: unknown) {
  if (value === null) return null
  if (typeof value !== 'string' || value.length > 80) throw bad('Invalid photo tracking')
  const code = cleanTracking(value)
  if (!code || /^GCN?-/.test(code)) throw bad('Invalid photo tracking')
  return code
}

function photoTracks(form: FormData, total: number, allowBlank = false) {
  if (!form.has('photo_tracking')) return null
  const raw = form.get('photo_tracking')
  if (typeof raw !== 'string' || raw.length > 84000 || !total || total > MAX_ORIGIN_PHOTOS) throw bad('Invalid photo tracking')
  let values: unknown
  try { values = JSON.parse(raw) } catch { throw bad('Invalid photo tracking') }
  if (!Array.isArray(values) || values.length !== total) throw bad('Invalid photo tracking')
  const tracks = values.map(photoCode)
  if ((!allowBlank && tracks.includes(null)) || !tracks.some(Boolean)) throw bad('Invalid photo tracking')
  return tracks
}

// Keep the existing upload binding small for a thousand long waybills.
async function snapshotKey(value: unknown) {
  const bytes = new TextEncoder().encode(JSON.stringify(value))
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
}

// Dubai evidence review. Resolve storage paths, identity and parcel IDs on
// the server. The browser can propose numbers only for its current 12 images.
// Snapshot keys guard against a different staff member, page or owner. Neither
// a suggested barcode nor a preview grants permission to modify an item.
const REVIEW_PHOTOS = 12
const reviewChanged = () => new Fail(409, 'Photo batch changed', { code:'photo_changed' })
function photoTotals(row: any) {
  if (!row || !['total','linked','refs','missing','matches','blocked'].every(k => Number.isSafeInteger(row[k]) && row[k]>=0)
    || row.total !== row.linked + row.missing + row.refs + row.blocked || row.matches > row.refs) throw reviewChanged()
  return {total:row.total,linked:row.linked,refs:row.refs,missing:row.missing,matches:row.matches,blocked:row.blocked}
}
function reviewLine(row: any, load: string | null) {
  if (typeof row?.id !== 'string' || !UUID.test(row.id) || typeof row.load_id !== 'string' || !UUID.test(row.load_id)
      || (load && row.load_id !== load) || !['receiving','shipped','arrived'].includes(row.status)
      || !['land','air','sea'].includes(row.mode) || !row.name || typeof row.name !== 'string'
      || !row.load_code || typeof row.load_code !== 'string' || typeof row.item_type !== 'string'
      || !(row.gc_code === null || typeof row.gc_code === 'string')) throw reviewChanged()
  return { id:row.id, load_id:row.load_id, load_code:row.load_code, mode:row.mode, status:row.status, name:row.name,
    gc_code:row.gc_code, item_type:row.item_type, ...photoTotals(row) }
}
async function dubaiPhotoReview(admin: any, staff: any, can: Caps, data: any) {
  if (!can.dubai) throw forbidden()
  const { mode, group, skip } = data
  const listing = mode === 'list', page = mode === 'page', commit = mode === 'save'
  const keys = ['mode','load_id',...(!listing ? ['item_id','group','skip'] : []),
    ...(!listing && !page ? ['version','changes'] : []),...(commit ? ['approval'] : [])]
  const stamp = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)
  if ((!listing && !page && !commit && mode !== 'preview') || Object.keys(data).some(k => !keys.includes(k)) ||
      (!listing && (!['missing','refs'].includes(group) || !Number.isSafeInteger(skip) || skip<0 || skip%REVIEW_PHOTOS)) ||
      (!listing && !page && (!stamp(data.version) || !Array.isArray(data.changes) ||
        !data.changes.length || data.changes.length>REVIEW_PHOTOS || (commit && !stamp(data.approval)))))
    throw bad('Invalid photo review')
  const load = listing && data.load_id === null ? null : uuid(data.load_id,'Load')
  const item = listing ? null : uuid(data.item_id,'Line')
  const args = {p_actor:staff.id,p_load:load,p_item:item}
  const {data:board,error} = await admin.rpc('cargo_dubai_photo_review_v1',args)
  if (error) throw error
  if (!Array.isArray(board?.lines)) throw reviewChanged()
  const totals = photoTotals(board)
  if (listing) {
    const lines = board.lines.map((row: any) => reviewLine(row,load))
    if (new Set(lines.map((r: any)=>r.id)).size !== lines.length ||
        (['refs','missing','matches'] as const).some(k => lines.reduce((s: number,r: any)=>s+r[k],0)!==totals[k]))
      throw reviewChanged()
    return { ...totals, lines }
  }
  if (board.lines.length !== 1 || board.lines[0]?.id !== item) throw reviewChanged()
  const {entries:raw,...meta} = board.lines[0], line = reviewLine(meta,load)
  const entries = raw ?? []
  if (!meta.updated_at || !Array.isArray(entries) || entries.length!==line.missing+line.refs ||
      entries.some((r: any,i: number) => !r || !Number.isSafeInteger(r.index) || r.index<0 || r.index>=line.total ||
        (i>0 && entries[i-1].index>=r.index) || typeof r.match!=='boolean' ||
        typeof r.path!=='string' || !r.path.startsWith('cargo/'+load+'/') ||
        r.path.length>512 || !/^cargo\/[a-zA-Z0-9_-]+([./][a-zA-Z0-9_-]+)+$/.test(r.path) ||
        (r.before === null ? r.match : typeof r.before!=='string'||!TRACKING.test(r.before))) ||
      new Set(entries.map((r: any)=>r.path)).size !== entries.length ||
      entries.filter((r: any)=>r.match).length !== line.matches) throw reviewChanged()
  const eligible = entries.filter((r: any) => group==='missing' ? r.before===null : r.before!==null)
  if (eligible.length !== (group==='missing' ? line.missing : line.refs)) throw reviewChanged()
  const rows = eligible.slice(skip,skip+REVIEW_PHOTOS)
  const version = await snapshotKey([staff.id,meta,group,skip,rows])
  if (page) {
    const links = await signPaths(admin,rows.map((r: any)=>r.path),15*60)
    return { line,group,skip,version,rows:rows.map((r: any)=>{
      const url=links.get(r.path)
      return { index:r.index, tracking:r.before, match:r.match, url:url?.startsWith('https://') ? url : null }
    }) }
  }
  if (version!==data.version) throw reviewChanged()
  const indexes = new Set<number>()
  const changes = data.changes.map((c: any)=>{
    if (!Number.isSafeInteger(c?.index) || indexes.has(c.index) || Object.keys(c).some(k=>k!=='index' && k!=='tracking'))
      throw bad('Invalid photo index')
    const row=rows.find((r: any)=>r.index===c.index)
    if (!row) throw reviewChanged()
    const tracking=photoCode(c.tracking)
    if (!tracking || /^(GCN?[-_]|GC[0-9]+$|GCBIN)/.test(tracking) || (!row.match && tracking===row.before))
      throw bad('Invalid photo tracking')
    indexes.add(c.index)
    return { index:c.index, path:row.path, before:row.before, tracking }
  })
  const check = async (p_plan: unknown) => {
    const r = await admin.rpc('cargo_check_dubai_photos_v1',{...args,p_meta:meta,p_changes:changes,p_plan})
    if (r.error) throw r.error
    if (indexes.has(r.data?.conflict)) throw new Fail(409,'Photo tracking belongs to another line or customer',
      {code:'photo_other',index:r.data.conflict})
    return r.data
  }
  const plan = (await check(null))?.plan
  if (!Array.isArray(plan) || plan.length!==changes.length || plan.some((p,i)=>p?.index!==changes[i].index ||
      p.tracking!==changes[i].tracking || typeof p.repeated!=='boolean' ||
      (p.parcel!==null && (typeof p.parcel!=='string' || !UUID.test(p.parcel))))) throw reviewChanged()
  const approval = await snapshotKey([version,changes,plan])
  const preview = plan.map(p=>({index:p.index,tracking:p.tracking,booked:p.parcel!==null,repeated:p.repeated}))
  if (!commit) return {version,approval,preview}
  if (data.approval!==approval) throw reviewChanged()
  const result=await check(plan)
  if (result?.saved!==changes.length) throw reviewChanged()
  return {saved:result.saved,version,approval,preview}
}

async function tagPhotos(admin: any, staff: any, can: Caps, data: any) {
  const id = uuid(data.item_id, 'Line')
  const stage = data.stage
  if (!['origin','erbil'].includes(stage) || !Array.isArray(data.changes) ||
      !data.changes.length || data.changes.length > MAX_ORIGIN_PHOTOS) throw bad('Invalid photo tracking')
  const item = await getItem(admin, id)
  if (stage === 'erbil' ? !can.erbil : !atOrigin(can, await getLoad(admin, item.load_id))) throw forbidden()
  if (!item.updated_at || data.updated_at !== item.updated_at ||
      (item.directory_customer_id ?? null) !== data.customer_id) throw new Fail(409, 'Photo batch changed')
  const paths = photoPaths(stage === 'origin' ? item.dubai_photos : item.erbil_photos)
  const indexes = new Set<number>()
  const changes = data.changes.map((c: any) => {
    if (!Number.isInteger(c?.index) || !paths[c.index] || indexes.has(c.index)) throw bad('Invalid photo tracking')
    indexes.add(c.index)
    return { path: paths[c.index], tracking: photoCode(c.tracking), before: photoCode(c.before) }
  })
  const result = await admin.rpc('cargo_tag_photos_v1', { p_item_id: id, p_actor: staff.id,
    p_stage: stage, p_updated_at: item.updated_at, p_customer_id: item.directory_customer_id ?? null, p_changes: changes })
  if (result.error) throw result.error
  if (result.data !== changes.length) throw new Fail(409, 'Photo batch changed')
  return { tagged: result.data }
}

// Reconcile a lost receipt without signing the customer's entire photo
// gallery or resending the parcel. Expose only the identity and edit state.
async function intakeCounts(admin: any, can: Caps, id: string) {
  if (!can.origins.includes('dubai')) throw forbidden()
  const fields = ['id','load_id','updated_at','directory_customer_id','gc_code','customer_label','item_type',
    'boxes','pieces','packed_parcels','scanned','erbil_arrived_at','delivered_at']
  const row = await getItem(admin, id, fields.join(','))
  const load = await getLoad(admin, row.load_id)
  if (originOf(load) !== 'dubai') throw forbidden()
  return { item: Object.fromEntries(fields.map(key => [key, row[key]])),
    load: { id: load.id, status: load.status, registered_in_erbil: Boolean(load.registered_in_erbil) } }
}

async function itemDetail(admin: any, can: Caps, id: string, withLinks = false) {
  const item = await getItem(admin, id)
  const [load, totals] = await Promise.all([getLoad(admin, item.load_id),
    admin.from('gc_erbil_load_totals').select('*').eq('load_id', item.load_id).maybeSingle()])
  if (totals.error) throw totals.error
  const dubai = photoPaths(item.dubai_photos), erbil = photoPaths(item.erbil_photos), handover = photoPaths(item.delivery_photos)
  const [signed, links] = await Promise.all([
    signPaths(admin, [...dubai, ...erbil, ...handover]),
    withLinks && (dubai.length || erbil.length) ? photoWaybills(admin, id) : {} as PhotoMap,
  ])
  let customer = null
  if (item.directory_customer_id) {
    const r = await admin.from('customer_directory').select('id,gc_code,name,whatsapp_phone,phone,whatsapp_group_name,auth_user_id').eq('id', item.directory_customer_id).maybeSingle()
    if (r.error) throw r.error
    if (r.data) customer = { id: r.data.id, gc_code: r.data.gc_code, name: r.data.name, whatsapp_phone: r.data.whatsapp_phone || r.data.phone || null, whatsapp_group_name: r.data.whatsapp_group_name || null, has_account: Boolean(r.data.auth_user_id) }
  }
  const stage = item.delivered_at ? 'delivered' : item.erbil_arrived_at ? 'erbil' : 'dubai'
  // The WhatsApp text quotes the customer's own amount, which only money roles may read.
  const all = await parcelsWhere(admin, 'item_id', id, PARCEL_COLUMNS + ',id,carrier,received_on,read_method,created_at')
  const cartons = cartonProgress(item, all), labels = lineLabels(item, all)
  const line = { ...item, ...cartons }
  const shareItem = { ...item, boxes: physical(line) + Number(line.shared || 0), rate_usd_per_kg: can.money ? item.rate_usd_per_kg : null }
  const stickers = all.filter((p) => p.kind === 'sticker')
  return {
    load: loadOut(load, can, totals.data), item: itemOut(line, can), customer,
    parcels: all.filter((p) => p.kind !== 'sticker'),
    sticker_set: stickers.length ? stickerSet(load, item, stickers) : null,
    ...(withLinks ? { photo_map: {
      origin: galleryLinks(dubai, signed, links), erbil: galleryLinks(erbil, signed, links),
    } } : {}),
    dubai_photos: dubai.map((p) => signed.get(p)).filter(Boolean),
    erbil_photos: erbil.map((p) => signed.get(p)).filter(Boolean),
    delivery_photos: handover.map((p) => signed.get(p)).filter(Boolean),
    cartons, labels: { room: labels.room, extra: labels.extra.length },
    whatsapp_text: whatsappText(stage as any, load, shareItem),
  }
}

// A public estimate and an approved cargo tariff serve different purposes.
// Count active types only. A partial response must not mark a route as empty.
async function rateCoverage(admin: any, can: Caps) {
  const origins = can.money ? ALL_ORIGINS : can.origins
  if (!origins.length) throw forbidden()
  const today = new Date().toISOString().slice(0, 10)
  const countTypes = async (list: any, keyOf: (row: any) => string) => {
    const { data, count, error } = await list.eq('is_active', true)
    if (error) throw error
    if (!Array.isArray(data) || count !== data.length) throw new Fail(503, 'Refresh the price list.', { code:'rate_list_incomplete' })
    const totals = new Map<string,number>()
    for (const row of data) {
      const key = keyOf(row)
      totals.set(key, (totals.get(key) ?? 0) + 1)
    }
    return totals
  }
  const [tariffs, estimates] = await Promise.all([
    countTypes(admin.from('cargo_rate_card').select('origin,mode', { count:'exact' }).in('origin', origins), row => row.origin + '/' + row.mode),
    // The list customers are quoted from. A quote takes only a price in force today,
    // and it also finds older prices written China, UAE or US.
    can.money ? countTypes(admin.from('pricing_rates').select('origin_key,transport_mode,effective_from,effective_to', { count:'exact' }).ilike('destination_key', 'erbil'), row => {
      if ((row.effective_from ?? today) > today || (row.effective_to ?? today) < today) return ''
      const origin = String(row.origin_key).toLowerCase()
      return (origin === 'uae' ? 'dubai' : origin === 'us' ? 'usa' : origin) + '/' + String(row.transport_mode).toLowerCase()
    }) : null,
  ])
  return origins.flatMap(origin => ROUTES[origin].map(mode => {
    const key = origin + '/' + mode
    return { origin, mode, types: tariffs.get(key) ?? 0, ...(estimates ? { estimates: estimates.get(key) ?? 0 } : {}) }
  }))
}

async function rates(admin: any, can: Caps, origin = 'dubai', mode = 'land', namesOnly = false) {
  const r0 = route(origin, mode)
  const card = await rateCard(admin, r0.origin, r0.mode, namesOnly || !can.money)
  const head = { origin: r0.origin, mode: r0.mode, billing_unit: r0.billing_unit }
  if (namesOnly || !can.money) return { ...head, types: card.filter((r: any) => can.money || r.is_active !== false).map((r: any) => ({ item_type: r.item_type })) }
  const { data, error } = await admin.from('cargo_customer_rates').select('directory_customer_id,item_type,sell_usd_per_kg,updated_at').eq('origin', r0.origin).eq('mode', r0.mode).order('item_type')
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
    ...head,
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
  if (can.money && url.searchParams.get('intake') !== '1') {
    const r = await admin.from('cargo_customer_rates').select('origin,mode,item_type,sell_usd_per_kg').eq('directory_customer_id', c.id)
    if (r.error) throw r.error
    out.rates = r.data ?? []
  }
  return { customer: out }
}

// Was this carrier parcel already received? Checked before the photos are
// uploaded, so a second scan of the same label is caught at once.
// Given a camera scan's id, also says whether the parcel was received in that scan: its first
// answer was lost, so the phone sent it again. A parcel received before (in another scan, or one
// by one) is never counted as one of this scan.
// Sealed cartons link existing waybills. Inventory, receipts and scans use
// the outer code, while origin staff can always reprint and inspect contents.
const PACK_CODE = /^(?:GC-[1-9]\d{1,5}|GCN)-[0-9A-F]{12}-C001$/
const packingChanged = () => new Fail(409, 'The carton or its contents changed. Refresh the list.', { code: 'pack_changed' })
async function outerLabel(admin: any, code: string) {
  if (!PACK_CODE.test(code)) return null
  const r = await admin.from('cargo_packed_cartons')
    .select('id,code,load_id,item_id,item_ids,gc_code,parcel_count,sealed_at,reopened_at,erbil_scanned_at')
    .eq('code', code).maybeSingle()
  if (r.error) throw r.error
  if (r.data?.reopened_at) throw new Fail(409, 'This label was cancelled when its carton was reopened.', { code: 'pack_retired' })
  return r.data ? { ...r.data, tracking_number: code, kind: 'packed', received_on: r.data.sealed_at?.slice(0,10) } : null
}
function packedOut(b: any) {
  return { id: b.id, code: b.code, item_id: b.item_id, sealed_at: b.sealed_at, parcel_count: b.parcel_count,
    trackings: b.tracking_numbers, received: Boolean(b.erbil_scanned_at) }
}
async function packingView(admin: any, can: Caps, id: string) {
  if (!can.origins.length) throw forbidden()
  const item = await getItem(admin, id)
  const load = await getLoad(admin, item.load_id)
  if (!atOrigin(can, load)) throw forbidden()
  const cid = item.directory_customer_id, gc = item.gc_code
  if (!cid || !gc) throw new Fail(409, 'Choose a registered customer first.', { code: 'pack_customer' })
  const editable = load.status === 'receiving' && !load.shipped_at
  // Only this customer on this load. A single carton can contain more than one product type.
  async function pages(table: string, columns: string) {
    const rows = []
    for (let from = 0; ; from += 1000) {
      let q = admin.from(table).select(columns).eq('load_id', load.id).eq('directory_customer_id', cid).eq('gc_code', gc)
      if (table === 'cargo_packed_cartons') q = q.is('reopened_at', null).order('sealed_at', { ascending: false })
      if (table === 'cargo_parcels') q = q.eq('kind','carrier').is('packed_carton_id', null)
        .is('erbil_scanned_at',null).is('delivered_at',null).order('created_at', { ascending: false })
      const r = await q.order('id').range(from, from + 999)
      if (r.error) throw r.error
      rows.push(...(r.data || []))
      if ((r.data || []).length < 1000) return rows
    }
  }
  const [boxes, lines, loose, directory] = await Promise.all([
    pages('cargo_packed_cartons', 'id,code,item_id,sealed_at,parcel_count,tracking_numbers,erbil_scanned_at'),
    editable ? pages('cargo_load_items', 'id,item_type,erbil_arrived_at,delivered_at') : [],
    editable ? pages('cargo_parcels', 'tracking_number,item_id,carrier') : [],
    customerById(admin, cid),
  ])
  const types = new Map(lines.filter(i => !i.erbil_arrived_at && !i.delivered_at).map(i => [i.id, i.item_type]))
  const current = Boolean(directory && directory.gc_code === gc && directory.is_active !== false)
  const boxed = new Set(boxes.flatMap(b => b.tracking_numbers))
  const available = current ? loose.filter(p => types.has(p.item_id) && !boxed.has(p.tracking_number))
    .map(p => ({ tracking_number: p.tracking_number, item_id: p.item_id, item_type: types.get(p.item_id), carrier: p.carrier })) : []
  return { load: loadOut(load, can), customer: { id: cid, gc_code: gc, name: current ? directory.name : item.customer_label },
    editable, verified: current, available, cartons: boxes.map(packedOut) }
}
async function changePacking(admin: any, staff: any, can: Caps, body: any, reopen: boolean) {
  if (!can.origins.length) throw forbidden()
  const load = await getLoad(admin, uuid(body.load_id, 'Load'))
  if (!atOrigin(can, load)) throw forbidden()
  if (reopen) {
    const id = uuid(body.carton_id, 'Carton')
    const code = cleanTracking(body.code)
    if (!code || !PACK_CODE.test(code)) throw bad('Invalid carton label')
    const { data, error } = await admin.rpc('cargo_reopen_carton_v1', {
      p_load_id: load.id, p_carton_id: id, p_code: code, p_actor: staff.id,
    })
    if (error) throw error
    if (typeof data?.reopened !== 'boolean') throw new Error('Invalid reopen response')
    if (data.reopened) await audit(admin, staff, 'carton_reopened', id, { load_id: load.id, code, count: data.parcel_count })
    return { reopened: data.reopened }
  }
  const line = uuid(body.item_id, 'Line'), customer = uuid(body.customer_id, 'Customer')
  const request = uuid(body.request_id, 'Request'), gc = cleanGc(body.gc_code)
  if (!gc || !Array.isArray(body.trackings) || !body.trackings.length || body.trackings.length > 5000) {
    throw new Fail(400, 'Choose 1 to 5000 waybills for one customer.', { code: 'pack_invalid' })
  }
  const keys = body.trackings.map((v: unknown) => typeof v === 'string' ? cleanTracking(v) : null)
  const distinct = new Set(keys)
  if (distinct.size !== keys.length || distinct.has(null)) throw new Fail(400, 'Check the selected waybills.', { code: 'pack_invalid' })
  const { data, error } = await admin.rpc('cargo_seal_carton_v1', {
    p_load_id: load.id, p_item_id: line, p_customer_id: customer, p_gc: gc, p_trackings: keys, p_request: request, p_actor: staff.id,
  })
  if (error) throw error
  const b = data?.carton
  if (!b?.id || !PACK_CODE.test(b.code) || b.request_id !== request || b.load_id !== load.id || b.item_id !== line ||
    b.directory_customer_id !== customer || b.gc_code !== gc || b.reopened_at || b.parcel_count !== keys.length ||
    !Array.isArray(b.tracking_numbers) || b.tracking_numbers.length !== keys.length || b.tracking_numbers.some((k: string) => !distinct.delete(k))) {
    throw packingChanged()
  }
  if (data.created) await audit(admin, staff, 'carton_sealed', b.id, { load_id: load.id, code: b.code, count: b.parcel_count, item_id: line })
  return { created: Boolean(data.created), carton: packedOut(b) }
}

async function findParcel(admin: any, tracking: string, session: string | null = null) {
  const { data, error } = await admin.from('cargo_parcels').select('tracking_number,carrier,kind,carton_no,carton_total,load_id,item_id,gc_code,received_on,created_at,receive_session').eq('tracking_number', tracking).limit(1)
  if (error) throw error
  const p = (data ?? [])[0] ?? await outerLabel(admin, tracking)
  if (!p) return null
  const [l, i] = await Promise.all([
    admin.from('cargo_loads').select('load_code,origin,mode').eq('id', p.load_id).maybeSingle(),
    admin.from('cargo_load_items').select('customer_label,item_type').eq('id', p.item_id).maybeSingle(),
  ])
  if (l.error) throw l.error
  if (i.error) throw i.error
  return { tracking_number: p.tracking_number, carrier: p.carrier ?? null, load_id: p.load_id, load_code: l.data?.load_code ?? null,
    origin: originOf(l.data), mode: modeOf(l.data), item_id: p.item_id, gc_code: p.gc_code ?? null,
    customer_label: i.data?.customer_label ?? null, item_type: i.data?.item_type ?? null, received_on: p.received_on,
    kind: p.kind === 'packed' || p.kind === 'sticker' ? p.kind : 'carrier', carton_no: p.carton_no ?? null, carton_total: p.carton_total ?? null,
    ...(p.kind === 'packed' ? { parcel_count: p.parcel_count } : {}),
    ...(session ? { this_scan: p.receive_session === session } : {}) }
}
// Overlap independent reads, then check them in the same priority order
// as before. A duplicate must still win over an unrelated lookup error.
function readResult<T>(result: PromiseSettledResult<T>): T {
  if (result.status === 'rejected') throw result.reason
  return result.value
}
async function parcelLookup(admin: any, can: Caps, url: URL) {
  if (!can.origins.length && !can.erbil && !can.rates) throw forbidden()
  const tracking = cleanTracking(url.searchParams.get('tracking'))
  if (!tracking) throw bad('Tracking number is required')
  const [seen, alert] = await Promise.allSettled([findParcel(admin, tracking), findPrealert(admin, tracking)])
  const parcel = readResult(seen)
  return { parcel, prealert: parcel ? null : readResult(alert) }
}

// Read-only, separate from the scan transaction. A lost or stale list must
// never replay a receipt or make a confirmed parcel appear unsuccessful.
async function erbilTracking(admin: any, staff: any, can: Caps, body: any) {
  if (!can.erbil) throw forbidden()
  if (typeof body.tracking !== 'string' || body.tracking.length > 90 || /[\x00-\x1f\x7f]/.test(body.tracking))
    throw bad('Invalid label')
  const tracking = cleanTracking(body.tracking)
  const skip = body.skip ?? 0, term = body.find ?? ''
  if (!tracking || /^GC[-_]?\d+$/.test(tracking) || !Number.isSafeInteger(skip) || skip < 0 || skip > 10000000 ||
      skip % 25 || typeof term !== 'string' || term.length > 60 || /[\x00-\x1f\x7f]/.test(term)) throw bad('Invalid receipt search')
  const find = trackingText(term)
  if (!/^[A-Z0-9._/-]{0,60}$/.test(find)) throw bad('Invalid receipt search')
  const load = body.load_id == null ? null : uuid(body.load_id, 'Load id')
  const item = body.item_id == null ? null : uuid(body.item_id, 'Item id')
  if (!!item !== !!load) throw bad('Invalid receipt selection')
  const { data:d, error } = await admin.rpc('gc_erbil_tracking_v1',{
    p_actor:staff.id, p_tracking:tracking, p_find:find, p_skip:skip,
  })
  if (error) throw error
  if (d === null || (item && (item !== d?.item_id || load !== d?.load_id))) {
    throw new Fail(409, 'Receipt selection changed.', { code:'receipt_changed' })
  }
  const outer = (s:unknown) => s === null || (typeof s === 'string' && PACK_CODE.test(s))
  if (!d || d.tracking !== tracking || !UUID.test(d.item_id) || !UUID.test(d.load_id) || !d.load_code ||
      !['customer','line'].includes(d.scope) || !(d.gc_code || d.customer_label) || !d.item_type ||
      !['receiving','shipped','arrived','closed'].includes(d.status) || !['carrier','sticker','packed'].includes(d.kind) ||
      !outer(d.outer_code) || (d.kind === 'packed' && d.outer_code !== tracking) ||
      (d.received_at !== null && !Number.isFinite(Date.parse(d.received_at))) || !Number.isFinite(Date.parse(d.checked_at)) ||
      d.skip !== skip || d.find !== find || !Array.isArray(d.rows) ||
      ![d.total,d.scanned,d.missing,d.matches,d.unknown,d.unlabelled].every(n=>Number.isSafeInteger(n) && n>=0) ||
      !d.total || d.scanned+d.missing !== d.total || d.matches>d.missing || (!find && d.matches!==d.missing) ||
      (d.received_at ? !d.scanned : !d.missing) || d.rows.length!==Math.max(0,Math.min(25,d.matches-skip)) ||
      d.rows.some((r:any)=>!r || typeof r.code!=='string' || !TRACKING.test(r.code) || !r.item_type ||
        !['carrier','sticker'].includes(r.kind) || !outer(r.outer_code) ||
        (find && !r.code.includes(find) && !r.outer_code?.includes(find)) ||
        (d.received_at && (r.code===tracking || r.outer_code===tracking))) ||
      new Set(d.rows.map((r:any)=>r.code)).size!==d.rows.length) throw new Error('Incomplete Erbil tracking list')
  // Whitelist fields even if the database adds columns. No phone, photo path
  // or directory identifier is needed on the receiving floor.
  return { tracking, kind:d.kind, received_at:d.received_at, outer_code:d.outer_code,
    load_id:d.load_id, load_code:d.load_code, origin:d.origin, status:d.status,
    item_id:d.item_id, item_type:d.item_type, gc_code:d.gc_code, customer_label:d.customer_label,
    scope:d.scope, total:d.total, scanned:d.scanned, missing:d.missing, unknown:d.unknown,
    unlabelled:d.unlabelled, skip, find, matches:d.matches, checked_at:d.checked_at,
    rows:d.rows.map((r:any)=>({code:r.code,kind:r.kind,item_type:r.item_type,outer_code:r.outer_code})) }
}

// Identify the customer by an exact origin waybill, including reviewed
// historical photos. Looking up a number cannot check it in or charge it.
async function waybillOwner(admin: any, staff: any, can: Caps, input: any) {
  if (!can.erbil) throw forbidden()
  if (typeof input.tracking !== 'string' || input.tracking.length > 90 || /[\r\n]/.test(input.tracking))
    throw bad('Invalid label')
  const tracking = cleanTracking(input.tracking)
  if (!tracking) throw bad('Tracking number is required')
  const { data, error } = await admin.rpc('cargo_waybill_owner_v1', { p_actor: staff.id, p_tracking: tracking })
  if (error) throw error
  if (data === null) return { tracking, owner: null }
  if (data?.tracking !== tracking || typeof data.booked !== 'boolean' ||
      !data.load_code || (!data.gc_code && !data.customer_label)) throw new Error('Invalid waybill owner')
  const progress = data.booked ? await erbilTracking(admin,staff,can,{tracking}) : null
  if (progress && (progress.kind !== 'carrier' || progress.gc_code !== data.gc_code ||
      progress.customer_label !== data.customer_label || progress.load_code !== data.load_code ||
      progress.origin !== data.origin || progress.item_type !== data.item_type)) {
    throw new Fail(409, 'Receipt selection changed.', {code:'receipt_changed'})
  }
  return { tracking, ...(progress ? { progress } : {}), owner: { gc_code: data.gc_code, customer_label: data.customer_label,
    item_type: data.item_type, origin: data.origin, load_code: data.load_code, booked: data.booked } }
}

// Read-only staff finder. The lookup is in the request body so a scanned
// number does not become a URL. Inventory already excludes closed lines,
// deliveries and goods with a local carrier. Never infer a shelf from history.
async function locateStock(admin: any, staff: any, can: Caps, input: any) {
  if (!can.origins.length && !can.erbil) throw forbidden()
  if (typeof input.code !== 'string' || input.code.length > 90 || /[\r\n]/.test(input.code)) throw bad('Invalid label')
  const code = trackingText(input.code)
  const gc = /^GC[-_]?\d{1,8}$/.test(code) ? cleanGc(code) : null
  const page = input.page ?? 0
  if (!TRACKING.test(gc || code) || !Number.isInteger(page) || page < 0 || page > 100000 || (!gc && page)) throw bad('Invalid label')
  const permitted = await admin.rpc('gc_depots', { p_actor: staff.id })
  if (permitted.error) throw permitted.error
  const allowed = [...can.origins, ...(can.erbil ? ['hawler'] : [])]
    .filter(place => Array.isArray(permitted.data) && permitted.data.includes(place))
  if (!allowed.length) throw forbidden()
  const stock = () => admin.from('gc_current_inventory')
    .select('parcel_id,tracking,kind,gc_code,load_id,load_code,depot,bin,condition')
    .in('depot', allowed)
  const size = 12
  const found = gc
    ? await stock().eq('gc_code', gc).order('tracking').order('parcel_id').range(page * size, page * size + size)
    : await stock().eq('tracking', code).range(0, 1)
  if (found.error) throw found.error
  let rows = found.data
  let outer: string | null = null
  // A parcel that has been packed is no longer a separate stock unit. Use
  // the sealed outer carton's current, branch-filtered position, if any.
  if (!gc && Array.isArray(rows) && !rows.length) {
    const member = await admin.from('cargo_parcels').select('packed_carton_id')
      .eq('tracking_number', code).maybeSingle()
    if (member.error) throw member.error
    outer = member.data?.packed_carton_id || null
    if (outer) {
      const box = await stock().eq('parcel_id', outer).eq('kind', 'sticker').range(0, 1)
      if (box.error) throw box.error
      rows = box.data
    }
  }
  if (!Array.isArray(rows) || rows.length > (gc ? size + 1 : 1)) throw new Fail(503, 'Inventory unavailable')
  const units = rows.slice(0, size).map((r: any) => {
    if (!allowed.includes(r.depot) || (gc ? r.gc_code !== gc : outer ? r.parcel_id !== outer : r.tracking !== code) ||
        !['carrier', 'sticker'].includes(r.kind) || !r.load_code || !TRACKING.test(r.tracking || '') ||
        !UUID.test(r.parcel_id) || !UUID.test(r.load_id)) throw new Fail(503, 'Inventory unavailable')
    return { id: r.parcel_id, tracking: r.tracking, kind: r.kind, gc: r.gc_code || null,
      depot: r.depot, bin: r.bin || null, condition: r.condition || null, load: r.load_code, load_id: r.load_id }
  })
  return { code: gc || code, page, more: rows.length > size, packed: !!outer && units.length === 1, units }
}

// ---------- pre-alerts ----------
// Courier numbers registered before the parcels arrive, by the customer in the
// portal or by staff for them. Scanning a registered number names its owner,
// even when the GC code on the label is missing or unreadable. Receiving the
// parcel for that customer marks the number received (database trigger).
async function findPrealert(admin: any, tracking: string) {
  const { data, error } = await admin.from('cargo_prealerts')
    .select('id,directory_customer_id,origin,description,expected_boxes,created_at,created_by_staff')
    .eq('tracking_number', tracking).eq('status', 'waiting').limit(1)
  if (error) throw error
  const p = (data ?? [])[0]
  if (!p) return null
  const customer = await directoryCustomer(admin, p.directory_customer_id)
  if (!customer) return null
  return { id: p.id, tracking_number: tracking, origin: ROUTES[String(p.origin)] ? String(p.origin) : 'dubai',
    description: p.description ?? null, expected_boxes: p.expected_boxes ?? null, created_at: p.created_at ?? null,
    added_by: p.created_by_staff ? 'staff' : 'customer', customer }
}
const chunks = <T>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size))
async function customersById(admin: any, ids: string[]) {
  const m = new Map<string, any>()
  for (const part of chunks([...new Set(ids.filter(Boolean).map(String))], 200)) {
    const { data, error } = await admin.from('customer_directory').select('id,gc_code,name,auth_user_id').in('id', part)
    if (error) throw error
    for (const c of data ?? []) m.set(String(c.id), { id: c.id, gc_code: c.gc_code ?? null, name: c.name ?? null, has_account: Boolean(c.auth_user_id) })
  }
  return m
}
// Waiting numbers at the warehouses this staff member works for (managers: all).
// A number that was received for someone else stays waiting and is flagged.
async function prealertList(admin: any, can: Caps, url: URL) {
  if (!can.manage) throw forbidden()
  const mine = can.rates ? ALL_ORIGINS : can.origins
  const want = text(url.searchParams.get('origin')).toLowerCase()
  if (want && !ROUTES[want]) throw bad('Origin must be dubai, china or usa')
  const scope = want ? mine.filter((o) => o === want) : mine
  if (!scope.length) throw forbidden()
  const { data, error } = await admin.from('cargo_prealerts')
    .select('id,directory_customer_id,tracking_number,origin,description,expected_boxes,created_at,created_by_staff')
    .eq('status', 'waiting').in('origin', scope).order('created_at', { ascending: false }).limit(500)
  if (error) throw error
  const rows: any[] = data ?? []
  const customers = await customersById(admin, rows.map((r) => r.directory_customer_id))
  const parcels = new Map<string, any>()
  for (const part of chunks(rows.map((r) => String(r.tracking_number)), 200)) {
    const r = await admin.from('cargo_parcels').select('tracking_number,load_id,gc_code,received_on').in('tracking_number', part)
    if (r.error) throw r.error
    for (const p of r.data ?? []) parcels.set(String(p.tracking_number), p)
  }
  const loads = await loadsById(admin, [...parcels.values()].map((p) => String(p.load_id)))
  return {
    origins: scope,
    prealerts: rows.map((r) => {
      const p = parcels.get(String(r.tracking_number))
      return {
        id: r.id, tracking_number: r.tracking_number, origin: String(r.origin), description: r.description ?? null,
        expected_boxes: r.expected_boxes ?? null, created_at: r.created_at ?? null, added_by: r.created_by_staff ? 'staff' : 'customer',
        customer: customers.get(String(r.directory_customer_id)) ?? null,
        received_for_other: p ? { gc_code: p.gc_code ?? null, load_code: loads.get(String(p.load_id))?.load_code ?? null, received_on: p.received_on ?? null } : null,
      }
    }),
  }
}
// Who holds numbers that came back "taken": staff may see it, customers never do.
async function prealertHolders(admin: any, trackings: string[]) {
  const holders = new Map<string, string>()
  if (!trackings.length) return new Map<string, any>()
  const [open, parcels] = await Promise.all([
    admin.from('cargo_prealerts').select('tracking_number,directory_customer_id').in('tracking_number', trackings).neq('status', 'cancelled'),
    admin.from('cargo_parcels').select('tracking_number,directory_customer_id').in('tracking_number', trackings),
  ])
  if (open.error) throw open.error
  if (parcels.error) throw parcels.error
  for (const r of [...(parcels.data ?? []), ...(open.data ?? [])]) if (r.directory_customer_id) holders.set(String(r.tracking_number), String(r.directory_customer_id))
  const customers = await customersById(admin, [...holders.values()])
  return new Map([...holders].map(([t, id]) => [t, customers.get(id) ?? null]))
}
async function staffPrealertAdd(admin: any, staff: any, can: Caps, body: any) {
  if (!can.manage) throw forbidden()
  const gc = cleanGc(body.gc_code)
  if (!gc) throw bad('GC customer code is required')
  const customer = await findCustomer(admin, gc)
  if (!customer) throw new Fail(404, `Customer ${gc} was not found`)
  if (customer.is_active === false) throw new Fail(409, 'This customer is not active.', { code: 'prealert_customer' })
  const origin = text(body.origin).toLowerCase() || 'dubai'
  if (!ROUTES[origin]) throw bad('Origin must be dubai, china or usa')
  const raw: unknown[] = Array.isArray(body.tracking_numbers) ? body.tracking_numbers.slice(0, 500)
    : String(body.tracking_numbers ?? '').slice(0, 40000).split(/[\r\n,;،]+/)
  const numbers = [...new Set(raw.map(trackingText).filter(Boolean))]
  if (!numbers.length || numbers.length > 50) throw new Fail(400, 'Enter 1 to 50 tracking numbers at a time.', { code: 'prealert_count' })
  const boxes = wholeNumber(body.expected_boxes, 'Expected cartons', 9999, null)
  if (boxes === 0) throw bad('Expected cartons must be a whole number from 1 to 9999')
  const { data, error } = await admin.rpc('cargo_prealert_add', {
    p_customer_id: customer.id, p_origin: origin, p_trackings: numbers, p_description: oneLine(body.description, 200),
    p_expected_boxes: boxes, p_user_id: null, p_staff_id: staff.id,
  })
  if (error) throw error
  const rows: any[] = Array.isArray(data) ? data : []
  const holders = await prealertHolders(admin, rows.filter((r) => r.result === 'taken').map((r) => String(r.tracking_number)))
  const results = rows.map((r) => ({ tracking_number: String(r.tracking_number), result: String(r.result), id: r.prealert_id ?? null,
    ...(r.result === 'taken' ? { holder: holders.get(String(r.tracking_number)) ?? null } : {}) }))
  const summary: Record<string, number> = { added: 0, exists: 0, received: 0, taken: 0, invalid: 0 }
  for (const r of results) if (r.result in summary) summary[r.result] += 1
  await audit(admin, staff, 'prealert_added', customer.id, { gc_code: customer.gc_code || gc, origin, numbers: numbers.length, ...summary })
  return { results, summary, customer: { id: customer.id, gc_code: customer.gc_code || gc, name: customer.name, has_account: Boolean(customer.auth_user_id) } }
}
async function staffPrealertCancel(admin: any, staff: any, can: Caps, body: any) {
  if (!can.manage) throw forbidden()
  const id = uuid(body.id, 'Pre-alert')
  const { data, error } = await admin.from('cargo_prealerts').update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
    .eq('id', id).eq('status', 'waiting').select('id,tracking_number,directory_customer_id').maybeSingle()
  if (error) throw error
  if (!data) throw new Fail(409, 'Only a waiting number can be cancelled.', { code: 'prealert_not_waiting' })
  await audit(admin, staff, 'prealert_cancelled', id, { tracking: data.tracking_number, customer: data.directory_customer_id })
  return { cancelled: data.id }
}

// ---------- carton stickers ----------
// GC-244-7F3A09C2-C001 … C003: the customer's code, a print batch and the
// carton. A customer without a GC code gets GCN-… The barcode on the sticker
// carries this code, so scanning it later names the customer at once.
export function stickerCodes(gc: unknown, count: number, batch = crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()) {
  const code = text(gc).toUpperCase()
  const head = /^GC-[1-9]\d{1,5}$/.test(code) ? code : 'GCN'
  return Array.from({ length: count }, (_, i) => `${head}-${batch}-C${String(i + 1).padStart(3, '0')}`)
}
// What a sticker shows: code, name, route, load, carton n / total and when it was printed.
function stickerSet(load: any, item: any, rows: any[]) {
  return {
    item_id: item.id, gc_code: item.gc_code ?? null, name: item.customer_label ?? null, item_type: item.item_type ?? null,
    load_code: load.load_code, origin: originOf(load), mode: modeOf(load),
    stickers: rows.map((r) => ({ code: r.tracking_number, carton: r.carton_no, total: r.carton_total, created_at: r.created_at ?? null, erbil_scanned_at: r.erbil_scanned_at ?? null })),
  }
}
// `own`: the courier number of the first carton. That carton already has a code, so its sticker repeats it.
async function registerStickers(admin: any, staff: any, item: any, load: any, count: number, receivedOn: string, own: string | null = null, photoBatch?: string) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const now = new Date().toISOString()
    const rows = stickerCodes(item.gc_code, count).map((code, i) => ({
      tracking_number: code, carrier: STICKER_CARRIER, kind: 'sticker', carton_no: i + 1, carton_total: count,
      load_id: load.id, item_id: item.id, directory_customer_id: item.directory_customer_id ?? null, gc_code: item.gc_code ?? null,
      received_on: receivedOn, read_method: 'manual', created_by: staff.id, created_at: now,
      ...(photoBatch ? { receive_session: photoBatch } : {}),
    }))
    const fresh = own ? rows.slice(1) : rows
    const { error } = fresh.length ? await admin.from('cargo_parcels').insert(fresh) : { error: null }
    if (!error) return stickerSet(load, item, own ? [{ ...rows[0], tracking_number: own }, ...fresh] : rows)
    if (error.code !== '23505') throw error   // a batch id already used: draw another
  }
  throw new Error('Could not make unique sticker codes')
}
// Look up only this intake's stickers. A merged customer line may carry
// many other print runs. A replay never inserts another parcel or sticker.
async function replayPhotoStickers(admin: any, batch: PhotoBatch, item: any, load: any, count: number, own: string | null) {
  try {
    const skip = own ? 1 : 0
    const { data, error } = await admin.from('cargo_parcels')
      .select('tracking_number,carton_no,carton_total,created_at,erbil_scanned_at')
      .eq('item_id', item.id).eq('load_id', load.id).eq('created_by', batch.p_actor)
      .eq('kind', 'sticker').eq('receive_session', batch.p_batch).order('carton_no')
    if (error || !Array.isArray(data) || data.length !== count - skip ||
        data.some((p, i) => p.carton_no !== i + 1 + skip || p.carton_total !== count || !p.tracking_number)) {
      return { sticker_set: null, stickers_failed: true }
    }
    const rows = own ? [{ tracking_number: own, carton_no: 1, carton_total: count, created_at: data[0]?.created_at ?? item.updated_at }, ...data] : data
    return { sticker_set: stickerSet(load, item, rows), stickers_failed: false }
  } catch {
    return { sticker_set: null, stickers_failed: true }
  }
}
// Every code counts as a carton, so a line gets no more codes than it has cartons.
// room: cartons still without a code. Pieces count only when no carton was counted: beside cartons they may be inside them.
// extra: codes beyond the goods, printed as name tags. Only what nobody scanned, packed or delivered can go, the newest first.
const freeSticker = (p: any) => p.kind === 'sticker' && !p.packed_carton_id && !p.erbil_scanned_at && !p.delivered_at
export function lineLabels(item: any, parcels: any[]) {
  const boxes = Number(item?.boxes || 0), pieces = Number(item?.pieces || 0)
  const c = cartonProgress(item, parcels), packed = Boolean(c.packed_parcels)
  const free = parcels.filter(freeSticker).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || Number(b.carton_no) - Number(a.carton_no))
  return {
    room: boxes > 0 || packed ? c.expected - c.registered : Math.max(0, Math.max(1, pieces) - c.registered),
    extra: packed ? [] : free.slice(0, Math.max(0, c.registered - boxes - pieces)),
  }
}
const lineCodes = (admin: any, id: string) => parcelsWhere(admin, 'item_id', id, PARCEL_COLUMNS + ',created_at')
// Codes for cartons that have none (more cartons, or goods received before stickers existed).
async function makeStickers(admin: any, staff: any, can: Caps, body: any) {
  const item = await getItem(admin, uuid(body.item_id, 'Line'))
  const load = await getLoad(admin, item.load_id)
  if (!(can.rates || atOrigin(can, load))) throw forbidden('Only warehouse staff of the origin can print stickers')
  if (load.status === 'closed') throw new Fail(409, 'This load is closed. Reopen it first.')
  const count = wholeNumber(body.count, 'Stickers', MAX_STICKERS, null)
  if (!count) throw bad(`Enter how many stickers to print (1 to ${MAX_STICKERS})`)
  const { room } = lineLabels(item, await lineCodes(admin, item.id))
  if (count > room) throw new Fail(409, room ? `Only ${room} cartons have no code yet.` : 'Every carton already has a code.', { code: 'labels_full', room })
  const set = await registerStickers(admin, staff, item, load, count, isoDate(null))
  await audit(admin, staff, 'stickers_printed', item.id, { load_id: load.id, count, first: set.stickers[0]?.code ?? null })
  return { sticker_set: set }
}
// Codes printed as name tags made cartons that do not exist. The number must be the one staff saw.
async function removeStickers(admin: any, staff: any, can: Caps, body: any) {
  const item = await getItem(admin, uuid(body.item_id, 'Line'))
  const load = await getLoad(admin, item.load_id)
  if (!(can.rates || (atOrigin(can, load) && load.status === 'receiving'))) throw forbidden('Only managers can remove stickers after the load has left')
  if (load.status === 'closed') throw new Fail(409, 'This load is closed. Reopen it first.')
  const count = wholeNumber(body.count, 'Stickers', 9999, null)
  if (!count) throw bad('Enter how many stickers to remove')
  const { extra } = lineLabels(item, await lineCodes(admin, item.id))
  if (count !== extra.length) throw new Fail(409, 'The stickers of this line changed.', { code: 'labels_changed' })
  const codes: string[] = []
  for (const part of chunks(extra.map((p) => p.tracking_number), 150)) {
    // The conditions again: a sticker scanned a moment ago stays.
    const r = await admin.from('cargo_parcels').delete().eq('item_id', item.id).eq('kind', 'sticker').in('tracking_number', part)
      .is('packed_carton_id', null).is('erbil_scanned_at', null).is('delivered_at', null).select('tracking_number')
    if (r.error) throw r.error
    codes.push(...(r.data ?? []).map((p: any) => p.tracking_number))
  }
  await audit(admin, staff, 'stickers_removed', item.id, { load_id: load.id, count: codes.length, codes })
  return { removed: codes.length }
}

// ---------- writes ----------
export async function nextLoadCode(admin: any, origin = 'dubai', mode = 'land') {
  const { data, error } = await admin.from('cargo_loads').select('load_code').eq('origin', origin).eq('mode', mode).order('opened_at', { ascending: false }).limit(500)
  if (error) throw error
  const prefix = CODE_PREFIX[`${origin}/${mode}`]
  let max = 0
  if (!prefix) {
    // Only sequential numbers and numeric ranges (48-52). A date such
    // as 28-12-2026 or a custom identifier is a name, not a counter.
    for (const r of data ?? []) {
      const m = /^(\d{1,12})(?:\s*-\s*(\d{1,12}))?$/.exec(String(r.load_code).trim())
      if (m) max = Math.max(max, Number(m[1]), Number(m[2] || 0))
    }
    return String(max + 1)
  }
  const own = new RegExp(`^${prefix}-(\\d+)$`, 'i')
  for (const r of data ?? []) { const m = String(r.load_code).match(own); if (m) max = Math.max(max, Number(m[1])) }
  return `${prefix}-${max + 1}`
}

const BAD_LOAD_CODE = 'Load number may use letters, digits, space ( ) / + -'
// What every load starts with: its carrier, the carrier's prices and an exchange rate.
async function loadStart(admin: any, r0: ReturnType<typeof route>, fx: number | null) {
  const [prices, current] = await Promise.all([
    rateCard(admin, r0.origin, r0.mode), fx === null ? activeConversion(admin) : null,
  ])
  const value = fx ?? current?.rate
  if (!validRate(value)) throw new Fail(409, 'Refresh the exchange rate.', { code: 'load_fx_changed' })
  const carrierRates: Record<string, number> = {}
  for (const r of prices) if (r.is_active !== false) carrierRates[r.item_type] = Number(r.carrier_usd_per_kg)
  return { origin: r0.origin, mode: r0.mode, billing_unit: r0.billing_unit,
    carrier_name: CARRIER_DEFAULT[r0.mode], carrier_rates: carrierRates, fx_iqd_per_usd: value }
}
async function createLoad(admin: any, staff: any, can: Caps, body: any) {
  const r0 = route(body.origin, body.mode)
  if (!(can.rates || can.origins.includes(r0.origin))) throw forbidden(`Only ${r0.origin} warehouse staff or managers can open a ${r0.origin} load`)
  // New forms send a stable UUID and the displayed number. A lost response
  // can be retried even if another operator has opened the next load since.
  const id = has(body, 'client_load_id') ? uuid(body.client_load_id, 'Load id') : null
  const code = text(body.load_code) || (id ? '' : await nextLoadCode(admin, r0.origin, r0.mode))
  if (!LOAD_CODE.test(code)) throw bad(BAD_LOAD_CODE)
  const override = can.rates && has(body, 'fx_iqd_per_usd')
  const checkRate = can.rates && has(body, 'expected_fx_iqd_per_usd')
  const fx = override ? rateInput(body.fx_iqd_per_usd) : null
  const expected = checkRate ? rateInput(body.expected_fx_iqd_per_usd) : null
  if ((override && !validRate(fx)) || (checkRate && (!validRate(expected) || override))) throw bad('Invalid exchange rate')
  const notes = shortText(body.notes, 'Notes', 2000)
  const carrier = can.rates && shortText(body.carrier_name, 'Carrier', 60)
  const saved = async () => {
    if (!id) return null
    const { data: l, error } = await admin.from('cargo_loads').select('*').eq('id', id).maybeSingle()
    if (error) throw error
    if (!l) return null
    if (l.created_by !== staff.id || l.registered_in_erbil || l.load_code !== code ||
        originOf(l) !== r0.origin || modeOf(l) !== r0.mode || text(l.notes) !== text(notes) ||
        (carrier && l.carrier_name !== carrier) || ((fx || expected) && Number(l.fx_iqd_per_usd) !== (fx ?? expected))) {
      throw new Fail(409, 'Check the saved load before trying again.', { code: 'load_request_changed' })
    }
    return { load: loadOut(l, can), already: true }
  }
  const prior = await saved()
  if (prior) return prior
  const start = await loadStart(admin, r0, fx)
  if (expected && start.fx_iqd_per_usd !== expected) {
    throw new Fail(409, 'Refresh the exchange rate.', { code: 'load_fx_changed' })
  }
  const row: Record<string, unknown> = { ...start, ...(id ? { id } : {}), load_code: code, status: 'receiving',
    notes, created_by: staff.id, updated_by: staff.id }
  if (carrier) row.carrier_name = carrier
  const { data, error } = await admin.from('cargo_loads').insert(row).select('*').single()
  if (error?.code === '23505' && id) {
    const twin = await saved()
    if (twin) return twin
    throw await usedLoadCode(admin, code)
  }
  if (error) throw error
  await audit(admin, staff, 'load_created', data.id, { load_code: code, origin: r0.origin, mode: r0.mode })
  return { load: loadOut(data, can) }
}

// ---------- loads and goods registered in Erbil ----------
// The origin could not register them, so a super admin or an admin enters them where they arrived.
// Nothing is made up for the origin: no receiving, no loading scan and no departure.
function calendarDay(v: unknown, label: string) {
  const s = text(v)
  if (!s) return null
  const at = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + 'T00:00:00Z') : null
  if (!at || Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== s) throw bad(`${label} must be YYYY-MM-DD`)
  return s
}
// The days of the month the goods are from, in order.
function goodsDates(v: unknown, until: string) {
  const days = [...new Set((Array.isArray(v) ? v : text(v).split(',')).map((d) => calendarDay(d, 'Goods day')).filter((d): d is string => !!d))].sort()
  if (days.length > 62) throw bad('Choose at most 62 goods days')
  if (days.length && days[days.length - 1] > until) throw new Fail(400, 'Goods cannot be from after the departure or arrival.', { code: 'goods_day_late' })
  return days
}
// What Erbil was told about the load. A total that is empty or 0 is not known.
function erbilFacts(body: any, stored?: any) {
  const today = erbilDay(), noon = (d: string) => d + 'T09:00:00.000Z'
  const arrivedOn = calendarDay(body.arrived_on, 'Arrival day'), shippedOn = calendarDay(body.shipped_on, 'Departure day')
  if (!arrivedOn || arrivedOn > today || arrivedOn < erbilDay(new Date(Date.now() - 366 * 86400_000))) throw new Fail(400, 'The arrival day must be within the last year.', { code: 'arrival_day' })
  if (shippedOn && shippedOn > arrivedOn) throw new Fail(400, 'A load cannot leave after it arrived.', { code: 'departure_day' })
  // A correction that leaves the day alone also leaves the hour.
  const kept = stored?.arrived_at && erbilDay(new Date(stored.arrived_at)) === arrivedOn ? new Date(stored.arrived_at).toISOString() : null
  const arrivedAt = kept ?? (arrivedOn === today ? new Date().toISOString() : noon(arrivedOn))
  return {
    ...(kept ? {} : { arrived_at: arrivedAt }),
    shipped_at: shippedOn && (noon(shippedOn) < arrivedAt ? noon(shippedOn) : arrivedAt),
    goods_dates: goodsDates(body.goods_dates, shippedOn ?? arrivedOn),
    declared_cartons: wholeNumber(body.cartons, 'Cartons', 99999, null) || null,
    declared_weight_kg: decimal(body.weight_kg, 'Weight', 1000000) || null,
    declared_cbm: cbmValue(body.cbm) || null,
    notes: shortText(body.notes, 'Notes', 2000),
  }
}
async function usedLoadCode(admin: any, code: string) {
  const { data } = await admin.from('cargo_loads').select('id,load_code,status,origin,mode').eq('load_code', code).maybeSingle()
  return new Fail(409, 'This load number is already used.', { code: 'load_exists', load: data ?? null })
}
// The phone gives the load its id, so a form sent again after a lost answer opens the load it already saved.
async function registerErbilLoad(admin: any, staff: any, can: Caps, body: any) {
  if (!can.register) throw forbidden('Only a super admin or an admin can register a load in Erbil')
  const id = uuid(body.id, 'Load id')
  if (!text(body.origin) || !text(body.mode)) throw bad('Choose where the load came from')
  const r0 = route(body.origin, body.mode)
  const typed = text(body.load_code)
  if (typed && !LOAD_CODE.test(typed)) throw bad(BAD_LOAD_CODE)
  const facts = erbilFacts(body)
  const saved = async () => {
    const { data, error } = await admin.from('cargo_loads').select('*').eq('id', id).maybeSingle()
    if (error) throw error
    return data && { load: loadOut(data, can), already: true }
  }
  const before = await saved()
  if (before) return before
  const start = await loadStart(admin, r0, null)
  for (let attempt = 0; ; attempt++) {
    const code = typed || await nextLoadCode(admin, r0.origin, r0.mode)
    const { data, error } = await admin.from('cargo_loads').insert({ ...start, ...facts, id, load_code: code, status: 'arrived', registered_in_erbil: true,
      created_by: staff.id, updated_by: staff.id }).select('*').single()
    if (!error) {
      await audit(admin, staff, 'erbil_load_registered', id, { load_code: code, origin: r0.origin, mode: r0.mode, arrived_on: text(body.arrived_on), goods_dates: facts.goods_dates })
      return { load: loadOut(data, can) }
    }
    if (error.code !== '23505') throw error
    const twin = await saved()
    if (twin) return twin
    // A suggested number was taken a moment ago: suggest again. A typed one belongs to another load.
    if (typed || attempt >= 2) throw await usedLoadCode(admin, code)
  }
}
async function deleteErbilLoad(admin: any, staff: any, can: Caps, body: any) {
  if (!can.register) throw forbidden('Only a super admin or an admin can delete a load')
  const load = await getLoad(admin, uuid(body.id, 'Load id'))
  const { error } = await admin.rpc('cargo_erbil_delete_load_v1', { p_load: load.id, p_actor: staff.id })
  if (error) throw error
  await audit(admin, staff, 'erbil_load_deleted', load.id, { load_code: load.load_code, origin: originOf(load), mode: modeOf(load) })
  return { deleted: load.id }
}
// A courier number of a parcel, never one of our stickers or a customer code.
function labelCode(v: unknown) {
  const code = cleanTracking(v)
  if (!code || /^GC(?:N?-|\d+$)/.test(code)) throw bad('Check the scanned labels')
  return code
}
function scannedLabels(v: unknown) {
  let list: any = null
  try { list = text(v) ? JSON.parse(String(v)) : [] } catch { /* refused below */ }
  if (!Array.isArray(list) || list.length > MAX_LABELS) throw bad('Check the scanned labels')
  const labels = list.map((x: any) => ({ code: labelCode(x?.code), carrier: oneLine(x?.carrier, 40), method: READ_METHODS.has(text(x?.method)) ? text(x.method) : 'manual', owner: oneLine(x?.owner, 40) }))
  if (new Set(labels.map((x) => x.code)).size !== labels.length) throw bad('Check the scanned labels')
  return labels
}
async function knownLabels(admin: any, staff: any, codes: string[]) {
  const { data, error } = await admin.rpc('cargo_erbil_labels_v1', { p_actor: staff.id, p_codes: codes })
  if (error) throw error
  if (!Array.isArray(data?.taken) || !Array.isArray(data.owners)) throw new Error('cargo_erbil_labels_v1 returned no lists')
  return { taken: data.taken, owners: data.owners }
}
// Asked while staff scan: which of these parcels are registered already, and which customer announced one in advance.
async function checkErbilLabels(admin: any, staff: any, can: Caps, body: any) {
  if (!can.register) throw forbidden('Only a super admin or an admin can register goods in Erbil')
  const codes = Array.isArray(body.codes) ? [...new Set<string>(body.codes.slice(0, MAX_LABELS + 1).map(labelCode))] : []
  if (!codes.length || codes.length > MAX_LABELS) throw bad('Check the scanned labels')
  return await knownLabels(admin, staff, codes)
}
// One customer's goods of one type: the line, its scanned parcels, a received sticker for every carton without a label,
// weight, price, photos and the customer's notice in one save. Sending the same save again finds the first one.
async function registerErbilLine(admin: any, staff: any, can: Caps, form: FormData) {
  if (!can.register) throw forbidden('Only a super admin or an admin can register goods in Erbil')
  const loadId = uuid(form.get('load_id'), 'Load'), request = uuid(form.get('request'), 'Request')
  const addTo = text(form.get('add_to')) ? uuid(form.get('add_to'), 'Line') : null
  const type = itemType(form.get('item_type'))
  const boxes = wholeNumber(form.get('boxes'), 'Boxes', 999)!, pieces = wholeNumber(form.get('pieces'), 'Pieces', 99999)!
  if (boxes + pieces < 1) throw bad('Enter the number of boxes or pieces')
  const labels = scannedLabels(form.get('labels'))
  if (labels.length > pieces) throw bad('Each scanned label is one piece')
  const weight = decimal(form.get('weight_kg'), 'Weight', 100000), cbm = cbmValue(form.get('cbm'))
  if (weight === 0 || cbm === 0) throw bad('Weight and CBM must be more than 0')
  const typed = decimal(form.get('rate_usd_per_kg'), 'Price', 10000)
  const rawGc = text(form.get('gc_code')), code = cleanGc(rawGc)
  if (rawGc && !code) throw bad('GC customer code is not valid')
  const load = await getLoad(admin, loadId)
  if (load.status === 'closed') throw new Fail(409, 'This load is closed. Reopen it first.', { code: 'load_closed' })
  if (load.status !== 'arrived') throw new Fail(409, 'This load has not arrived in Erbil yet.', { code: 'load_not_arrived' })
  const dates = goodsDates(form.get('dates'), erbilDay(new Date(load.arrived_at ?? Date.now())))
  const customer = code ? await findCustomer(admin, code) : null
  if (code && !customer) throw new Fail(404, `Customer ${code} was not found`)
  const gc = customer ? customer.gc_code || code : null
  const label = customer ? text(customer.name).slice(0, 120) || gc : shortText(form.get('customer_label'), 'Customer name', 120)
  if (!label) throw bad('GC customer code or customer name is required')
  const price = typed ?? await listedPrice(admin, customer?.id ?? null, originOf(load), modeOf(load), type)
  // Another customer announced one of the parcels in advance: staff see that name first, and the next save carries it.
  // Of a parcel that is registered already the save itself tells.
  if (labels.length) {
    const { taken, owners } = await knownLabels(admin, staff, labels.map((x) => x.code))
    const strange = taken.length ? [] : owners.filter((o: any) => o.gc_code !== gc && o.gc_code !== labels.find((x) => x.code === o.code)?.owner)
    if (strange.length) throw new Fail(409, 'This parcel was registered in advance for another customer.', { code: 'labels_announced', owners: strange })
  }

  const batch = request.slice(0, 8), codes = stickerCodes(gc, labels.length ? boxes : Math.max(boxes, 1), batch.toUpperCase())
  const up = await uploadPhotos(admin, form, `cargo/${loadId}/erbil/${erbilDay()}`, false)
  const dropPhotos = async () => { if (up.paths.length) await admin.storage.from(BUCKET).remove(up.paths) }
  const { data, error } = await admin.rpc('cargo_erbil_register_line_v2', {
    p_load: loadId, p_actor: staff.id, p_codes: codes, p_add_to: addTo, p_labels: labels.map(({ owner: _, ...label }) => label), p_request: request,
    p_line: { directory_customer_id: customer?.id ?? null, gc_code: gc, customer_label: label, item_type: type, boxes, pieces, weight_kg: weight, cbm,
      rate_usd_per_kg: price, dubai_received_dates: dates, erbil_photos: up.photos },
  })
  const labelsTaken = (taken: any[]) => new Fail(409, 'These parcels are already registered.', { code: 'labels_taken', taken })
  if (error) {
    await dropPhotos()
    // Someone else may have registered one of these parcels at the same moment.
    const { taken } = error.code === '23505' && labels.length ? await knownLabels(admin, staff, labels.map((x) => x.code)) : { taken: [] }
    throw taken.length ? labelsTaken(taken) : error
  }
  if (data?.taken?.length) { await dropPhotos(); throw labelsTaken(data.taken) }
  const item = data?.item ?? data?.exists
  if (!item?.id || item.load_id !== loadId) { await dropPhotos(); throw new Error('cargo_erbil_register_line_v2 returned no line') }
  if (data.exists) {
    await dropPhotos()
    throw new Fail(409, 'This customer already has goods of this type on the load.', { code: 'line_exists',
      line: { ...itemOut(item, can), measured: data.measured === true, locked: data.locked ?? null } })
  }
  const again = data.repeated === true
  if (again) await dropPhotos()
  const measured = (unitOf(load) === 'cbm' ? cbm : weight) !== null
  // An addition without a weight stays quiet: the customer hears of the whole line when it is weighed.
  const note = measured
    ? await notifyCustomer(admin, item.directory_customer_id ?? null, `cargo:${item.id}:erbil` + (addTo ? `:${batch}` : ''), 'cargo_erbil_arrived',
      addTo ? 'وردەکاریی کاڵاکەت لە کۆگای هەولێر نوێ کرایەوە' : 'کاڵاکانت گەیشتنە هەولێر', arrivalBody(load, item))
    : addTo ? { linked: Boolean(customer?.auth_user_id), queued: false }
    : await notifyCustomer(admin, item.directory_customer_id ?? null, `cargo:${item.id}:erbil-cartons`, 'cargo_erbil_cartons', 'کارتۆنەکانت گەیشتنە هەولێر',
      `بار ${iso(load.load_code)} · ${iso(item.item_type)} · ${lineQuantity(item)}`)
  if (!again) await audit(admin, staff, 'erbil_line_registered', item.id, { load_id: loadId, load_code: load.load_code, gc_code: gc, item_type: type, boxes, pieces,
    weight_kg: weight, cbm, photos: up.paths.length, price: price === null ? null : typed === null ? 'list' : 'typed', ...(labels.length ? { labels: labels.length } : {}), ...(addTo ? { added: true } : {}) })
  const now = new Date().toISOString()
  return {
    item: itemOut(item, can), load: loadOut(load, can), ...(again ? { already: true } : {}),
    sticker_set: stickerSet(load, item, codes.map((tracking_number, i) => ({ tracking_number, carton_no: i + 1, carton_total: codes.length, created_at: now, erbil_scanned_at: load.arrived_at ?? now }))),
    customer: customer && { id: customer.id, gc_code: gc, name: customer.name, whatsapp_phone: customer.whatsapp_phone || customer.phone || null, has_account: Boolean(customer.auth_user_id) },
    notification: note, whatsapp_text: whatsappText('erbil', load, item, { first: !addTo }),
  }
}

async function updateLoad(admin: any, staff: any, can: Caps, body: any) {
  const id = uuid(body.id, 'Load id')
  const load = await getLoad(admin, id)
  const rateConflict = () => new Fail(409, 'Saved load exchange rate changed. Reopen the load.')
  const patch: Record<string, unknown> = {}
  if (has(body, 'load_code') || has(body, 'notes')) {
    if (!(can.rates || atOrigin(can, load))) throw forbidden()
    if (has(body, 'load_code')) { const c = text(body.load_code); if (!LOAD_CODE.test(c)) throw bad(BAD_LOAD_CODE); patch.load_code = c }
    if (has(body, 'notes')) patch.notes = shortText(body.notes, 'Notes', 2000)
  }
  // The page always sends all of these facts together.
  if (has(body, 'arrived_on')) {
    if (!can.register) throw forbidden('Only a super admin or an admin can change what Erbil registered')
    if (!load.registered_in_erbil) throw new Fail(409, 'The origin registered this load.', { code: 'not_erbil_load' })
    const facts = erbilFacts(body, load)
    const lines = await admin.from('cargo_load_items').select('dubai_received_dates').eq('load_id', id).limit(5000)
    if (lines.error) throw lines.error
    goodsDates((lines.data ?? []).flatMap((i: any) => i.dubai_received_dates ?? []).sort().slice(-1), text(body.shipped_on) || text(body.arrived_on))
    Object.assign(patch, facts)
  }
  if (has(body, 'final_cost_usd')) {
    if (!can.rates) throw forbidden('Only managers and accountants can change costs')
    patch.final_cost_usd = decimal(body.final_cost_usd, 'Final load cost', 1000000000000)
  }
  if (has(body, 'fx_iqd_per_usd') || has(body, 'carrier_rates') || has(body, 'carrier_name')) {
    if (!can.rates) throw forbidden('Only managers and accountants can change prices')
    if (has(body, 'fx_iqd_per_usd')) {
      const fx = rateInput(body.fx_iqd_per_usd)
      if (!validRate(fx)) throw bad('Invalid exchange rate')
      if (has(body, 'expected_fx_iqd_per_usd') && rateInput(body.expected_fx_iqd_per_usd) !== Number(load.fx_iqd_per_usd)) throw rateConflict()
      patch.fx_iqd_per_usd = fx
    }
    if (has(body, 'carrier_name')) { const n = shortText(body.carrier_name, 'Carrier', 60); if (!n) throw bad('Carrier is required'); patch.carrier_name = n }
    if (has(body, 'carrier_rates')) {
      if (!body.carrier_rates || typeof body.carrier_rates !== 'object' || Array.isArray(body.carrier_rates)) throw bad('Carrier prices must be an object')
      const out: Record<string, number> = {}
      for (const [k, v] of Object.entries(body.carrier_rates)) { const r = decimal(v, `Carrier price for ${k}`, 10000); if (r !== null) out[itemType(k)] = r }
      patch.carrier_rates = out
    }
  }
  if (!Object.keys(patch).length) throw bad('Nothing to change')
  if (load.status === 'closed' && (has(patch, 'load_code') || has(patch, 'carrier_rates') || has(patch, 'fx_iqd_per_usd') || has(patch, 'goods_dates'))) throw new Fail(409, 'This load is closed. Reopen it first.')
  patch.updated_by = staff.id
  const update = admin.from('cargo_loads').update(patch).eq('id', id)
  const changingFx = has(patch, 'fx_iqd_per_usd')
  // Test the saved rate, not the current market. A new quote does not
  // reprice this load. Do not apply a stale form partially after a race.
  const { data, error } = changingFx
    ? await update.eq('status', load.status).eq('fx_iqd_per_usd', load.fx_iqd_per_usd).select('*').maybeSingle()
    : await update.select('*').single()
  if (error?.code === '23505' && patch.load_code) throw await usedLoadCode(admin, String(patch.load_code))
  if (error) throw error
  if (changingFx && !data) throw rateConflict()
  await audit(admin, staff, 'load_updated', id, { fields: Object.keys(patch).filter((k) => k !== 'updated_by') })
  return { load: loadOut(data, can) }
}

async function loadingBoard(admin: any, staff: any, can: Caps, url: URL) {
  if (!can.origins.length) throw forbidden()
  const id = uuid(url.searchParams.get('id'), 'Load')
  const tab = url.searchParams.get('tab') || 'missing'
  const skip = wholeNumber(url.searchParams.get('skip'), 'Offset', 10000000)
  if (!['missing','checked','issues'].includes(tab)) throw bad('Unknown loading list')
  const {data, error} = await admin.rpc('gc_loading_board_v1', {
    p_load:id, p_actor:staff.id, p_tab:tab, p_skip:skip
  })
  if (error) throw error
  if (!data || data.tab !== tab || !Array.isArray(data.rows) || !Number.isInteger(data.pass) ||
      typeof data.ready !== 'boolean') throw new Error('Incomplete loading list')
  return data
}
async function checkLoading(admin: any, staff: any, can: Caps, body: any, undo: boolean) {
  if (!can.origins.length) throw forbidden()
  const code = typeof body.tracking === 'string' && cleanTracking(body.tracking)
  if (!code || !Number.isSafeInteger(body.pass) || body.pass < 1) throw bad('Invalid loading scan')
  const {data, error} = await admin.rpc('gc_check_loading_v1', {
    p_load:uuid(body.load_id, 'Load'), p_actor:staff.id, p_pass:body.pass, p_tracking:code,
    p_undo:undo ? uuid(body.mark, 'Check') : null
  })
  if (error) throw error
  return loadingResult(data,code,body.pass,undo)
}
function loadingResult(data:any,code:string,pass:number,undo:boolean) {
  const result = data?.result
  if (['inner','other','unknown','held'].includes(result)) {
    return {result, ...(result === 'inner' ? {outer:data.outer} : {})}
  }
  if (!(undo ? result==='unloaded' : result==='loaded' || result==='duplicate') || data.code!==code ||
    data.pass!==pass || !Number.isSafeInteger(data.checked) || data.checked < 0 || !data.mark) {
    throw new Error('Loading scan was not confirmed')
  }
  return data
}

async function loadingBatch(admin:any,staff:any,can:Caps,body:any) {
  if (!can.origins.length) throw forbidden()
  if (!Array.isArray(body.codes)||body.codes.length<2||body.codes.length>16||!Number.isSafeInteger(body.pass)||body.pass<1) throw bad('Invalid loading scan')
  const codes:string[]=body.codes.map((s:unknown)=>typeof s==='string'?cleanTracking(s):'')
  if(codes.some(code=>!code)||new Set(codes).size!==codes.length) throw bad('Invalid loading scan')
  const {data,error}=await admin.rpc('gc_check_loading_batch_v1',{
    p_load:uuid(body.load_id,'Load'),p_actor:staff.id,p_pass:body.pass,p_codes:codes
  })
  if(error) throw error
  if(!Array.isArray(data)||data.length!==codes.length)throw new Error('Incomplete scan results')
  return codes.map((code,i)=>{
    if(data[i]?.code!==code)throw new Error('Incomplete scan results')
    return {code,scan:loadingResult(data[i].scan,code,body.pass,false)}
  })
}

async function setLoadStatus(admin: any, staff: any, can: Caps, body: any) {
  const id = uuid(body.id, 'Load id')
  const to = text(body.status)
  const load = await getLoad(admin, id)
  if (!STATUS_FLOW[load.status]?.includes(to)) throw new Fail(409, `A ${load.status} load cannot become ${to || 'that'}`)
  if (to === 'shipped' && load.registered_in_erbil) throw new Fail(409, 'This load was registered in Erbil and cannot go back on the way.', { code: 'erbil_load' })
  const here = can.rates || atOrigin(can, load)
  const allowed = to === 'closed' || load.status === 'closed' ? can.rates
    : to === 'arrived' ? (can.erbil || here)
    : here
  if (!allowed) throw forbidden()
  const now = new Date().toISOString()
  const patch: Record<string, unknown> = { status: to, updated_by: staff.id }
  if (to === 'shipped') patch.shipped_at = load.shipped_at || now
  if (to === 'arrived') patch.arrived_at = load.arrived_at || now
  if (to === 'closed') patch.closed_at = now
  if (load.status === 'closed') patch.closed_at = null
  const dispatching = load.status==='receiving' && to==='shipped' && ['china','dubai'].includes(originOf(load))
  // A manager may send an unfinished load. The reason, the counts and the status are saved together.
  const explained = dispatching && has(body, 'reason')
  if (explained && can.role !== 'super_admin' && can.role !== 'admin') throw forbidden('Only managers can send a load with a reason')
  // Revalidate the pass in the same write. The database checks the actual live units under lock.
  if (dispatching && (!atOrigin(can, load) || !Number.isInteger(load.loading_pass) || body.pass!==load.loading_pass)) {
    throw new Fail(409,'Verify all cartons before dispatch.',{ code:'loading_incomplete' })
  }
  if (explained) {
    const reason = typeof body.reason === 'string' ? body.reason.replace(/\s+/g, ' ').trim() : ''
    if (reason.length < 5 || reason.length > 500) throw new Fail(400, 'Write the reason (5 to 500 characters).', { code:'reason_required' })
    const { data, error } = await admin.rpc('gc_dispatch_with_reason_v1', {
      p_load:id, p_actor:staff.id, p_pass:body.pass, p_reason:reason
    })
    if (error) throw error
    const sent = Array.isArray(data) ? data[0] : data
    if (sent?.id !== id || sent.status !== 'shipped') throw new Error('The departure was not confirmed')
    await audit(admin, staff, 'load_status', id, { from: load.status, to, reason })
    return { load: loadOut(sent, can), notified: await notifyDeparture(admin, load) }
  }
  let change = admin.from('cargo_loads').update(patch).eq('id', id).eq('status', load.status)
  if (dispatching) change=change.eq('loading_pass',body.pass)
  const { data, error } = await change.select('*').maybeSingle()
  if (error) throw error
  if (!data) throw new Fail(409, 'The load changed meanwhile. Reload and try again.')
  await audit(admin, staff, 'load_status', id, { from: load.status, to })
  if (load.status === 'receiving' && to === 'shipped') return { load: loadOut(data, can), notified: await notifyDeparture(admin, load) }
  if (load.status === 'shipped' && to === 'receiving') {
    const undone = await admin.from('customer_notifications').delete().eq('event_key', departureKey(id))
    if (undone.error) console.error('cargo-loads departure notice stays', undone.error.message)
  }
  return { load: loadOut(data, can) }
}

// Only accept normalized customer codes and a fixed decision vocabulary.
// Actor, time, load, tracking and registered customer are set by the server.
export function scanEvidence(form: FormData, gc: string | null, method: string) {
  const selected = cleanGc(form.get('scan_selected')) || gc
  const codes = [...new Set(text(form.get('label_gc')).slice(0,350).split(',').map(cleanGc).filter(Boolean))].slice(0,8)
  const reason = text(form.get('scan_reason'))
  const source = text(form.get('scan_source'))
  const evidence = ['camera','barcode','keys','ocr','manual','photo'].includes(source) ? source : method
  const derived = codes.length > 1 ? 'multiple' : codes.length && codes[0] !== selected ? 'other'
    : codes.length ? (reason === 'uncertain' || reason === 'unknown' ? reason : 'match')
    : reason === 'missing' ? 'missing' : evidence === 'manual' ? 'manual' : 'unverified'
  const decision = text(form.get('scan_decision')) === 'accepted'
  if (['other','multiple','uncertain','missing','unknown'].includes(derived) && !decision) {
    throw bad('The label needs confirmation.')
  }
  return { selected, codes, reason: derived, accepted: decision, source: evidence }
}

// Read both prices for the same route. Only consult the default when
// there is no customer-specific row. A zero price is also an override.
async function listedPrice(admin: any, customerId: string | null, origin: string, mode: string, type: string): Promise<number | null> {
  const [specific, standard] = await Promise.allSettled([
    customerId ? admin.from('cargo_customer_rates').select('sell_usd_per_kg').eq('directory_customer_id', customerId)
      .eq('origin', origin).eq('mode', mode).eq('item_type', type).maybeSingle() : null,
    admin.from('cargo_rate_card').select('sell_usd_per_kg').eq('origin', origin).eq('mode', mode).eq('item_type', type).maybeSingle(),
  ])
  const override = readResult(specific)
  if (override?.error) throw override.error
  const price = override?.data ? override : readResult(standard)
  if (price.error) throw price.error
  return price.data ? Number(price.data.sell_usd_per_kg) : null
}

// One receipt, many bounded requests. The database owns the ordered list of
// private object paths. Never accept a photo URL, storage key or owner ID from the client.
type PhotoBatch = { p_batch: string, p_actor: string, p_load_id: string, p_total: number, p_binding: Record<string, unknown> }
async function expirePhotoBatch(admin: any) {
  try {
    const { data, error } = await admin.rpc('cargo_photo_expired_v1')
    if (error) throw error
    if (!data?.batch || !Array.isArray(data.paths)) return
    for (const part of chunks<string>(data.paths, 100)) {
      const deleted = await admin.storage.from(BUCKET).remove(part)
      if (deleted.error) throw deleted.error
    }
    const done = await admin.rpc('cargo_photo_purged_v1', { p_batch: data.batch })
    if (done.error) throw done.error
  } catch { console.error('cargo-loads: retry expired photo cleanup later') }
}
async function savePhotoPart(admin: any, form: FormData, batch: PhotoBatch, prefix: string) {
  const offset = wholeNumber(form.get('photo_offset'), 'Photo offset', batch.p_total - 1, null)
  const { files } = checkedPhotos(form, true)
  if (offset === null || files.length !== form.getAll('photos').length || offset + files.length > batch.p_total) throw bad('Invalid photo batch')
  const args = { ...batch, p_offset: offset }
  const probe = await admin.rpc('cargo_photo_stage_v1', { ...args, p_photos: [] })
  if (probe.error) throw probe.error
  const end = offset + files.length
  const ack = { photo_batch: batch.p_batch, next_offset: end }
  if (probe.data?.next_offset === end) return ack // Response was lost after that part was recorded.
  if (probe.data?.next_offset !== offset || probe.data?.item_id) throw new Fail(409, 'Photo batch incomplete')
  if (!offset) await expirePhotoBatch(admin)
  const up = await uploadPhotos(admin, form, prefix, true)
  const { data, error } = await admin.rpc('cargo_photo_stage_v1', { ...args, p_photos: up.photos })
  // Each simultaneous request has its own new UUID paths. Only remove a
  // known loser, never remove on a timeout that might have followed a commit.
  if (data?.duplicate || error?.code === 'P0001') await admin.storage.from(BUCKET).remove(up.paths)
  if (error) throw error
  if (data?.next_offset !== end) throw new Fail(409, 'Photo batch incomplete')
  return ack
}

// Goods received at the load's origin (Dubai, China or USA). The action keeps
// its first name, dubai_receive, for the Staff Console already in use.
async function originReceive(admin: any, staff: any, can: Caps, form: FormData) {
  if (!can.origins.length) throw forbidden('Only warehouse staff of the origin can receive goods')
  const loadId = uuid(form.get('load_id'), 'Load')
  const load = await getLoad(admin, loadId)
  const origin = originOf(load), mode = modeOf(load)
  if (!can.origins.includes(origin)) throw forbidden(`Only ${origin} warehouse staff can receive goods into this load`)
  if (load.status !== 'receiving') throw new Fail(409, 'This load is no longer receiving goods. Open a new load.', { code: 'load_not_receiving' })
  const type = itemType(form.get('item_type'))
  const boxes = wholeNumber(form.get('boxes'), 'Boxes', 9999)!
  const pieces = wholeNumber(form.get('pieces'), 'Pieces', 99999)!
  if (boxes + pieces < 1) throw bad('Enter the number of boxes or pieces')
  const dubaiKg = originWeight(form.get('dubai_weight_kg'), true)
  const cbm = cbmValue(form.get('cbm'))
  const receivedOn = isoDate(form.get('received_on'))
  const tracking = cleanTracking(form.get('tracking_number'))
  const carrier = shortText(form.get('carrier'), 'Carrier', 40)
  const readMethod = READ_METHODS.has(text(form.get('read_method'))) ? text(form.get('read_method')) : 'manual'
  // A camera or scanner session for one customer's many parcels: no portal
  // notice per parcel (receive_summary sends one at the end), and a number
  // registered in advance for someone else is held until staff choose.
  const bulk = YES.has(text(form.get('bulk')).toLowerCase())
  const staging = form.get('action') === 'receive_photo_batch'
  const batched = staging || form.has('photo_batch') || form.has('photo_total') || form.has('photo_offset')
  const photoBatch = batched ? uuid(form.get('photo_batch'), 'Photo batch') : null
  const photoTotal = batched ? wholeNumber(form.get('photo_total'), 'Photos', MAX_ORIGIN_PHOTOS) : 0
  if (batched && (!photoTotal || bulk || (!staging && (form.has('photos') || form.has('photo_offset'))))) throw bad('Invalid photo batch')
  const prealertOk = YES.has(text(form.get('prealert_ok')).toLowerCase())
  const session = bulk ? sessionId(form.get('session')) : null
  if (bulk && (!session || !tracking)) throw bad('A scan session and tracking number are required for bulk receive')
  // One sticker per carton received now (one for loose pieces). A courier number stays the only code of its carton.
  const wantStickers = !bulk && YES.has(text(form.get('stickers')).toLowerCase())
  const stickerCount = boxes > 0 ? boxes : 1
  const tracks = photoTracks(form, photoTotal || form.getAll('photos').length)
  if (tracks && (bulk || tracks.length < 2 || tracks[0] !== tracking)) throw bad('Invalid photo tracking')
  const distinct = new Set(tracks || []).size
  const byPiece = form.get('photo_pieces') === '1'
  const named = form.get('photo_named') === '1'
  const split = form.get('photo_split') === '1'
  const inputLabel = text(form.get('customer_label'))
  // A missing account must never be interpreted as consent to receive by
  // name. A free-text customer has no portal, even on a repeated upload.
  if (named && (!byPiece || text(form.get('gc_code')) || !inputLabel || text(form.get('label_gc')) || text(form.get('scan_selected'))))
    throw bad('Check photo customer')
  if (inputLabel && !text(form.get('gc_code'))) {
    if (UUID.test(inputLabel) || (/^(?:G\W?C|CG)/i.test(inputLabel) && cleanGc(inputLabel))) throw bad('Check photo customer')
    if (bulk && form.has('photos') && (text(form.get('label_gc')) || text(form.get('scan_selected')) || prealertOk))
      throw bad('Check photo customer')
  }
  if (((tracks || split) && !byPiece) || (byPiece && (bulk || !tracking || (!named && !text(form.get('gc_code'))) || wantStickers ||
      (boxes !== 0 && !split) || boxes + pieces !== (distinct || 1) || (!tracks && (photoTotal || form.getAll('photos').length) !== 1) ||
      prealertOk))) throw bad('Check photo quantities and stickers')
  // Empty multipart parts must not turn a photographed piece into a
  // receipt with no evidence or shift the other numbers by one photo.
  if (!batched && (byPiece || (bulk && form.has('photos')))) {
    const count = checkedPhotos(form, true).files.length
    if (count !== form.getAll('photos').length || (bulk && count !== 1) ||
        (byPiece && (!tracking || /^GCN?-/.test(tracking)))) throw bad('Invalid photo tracking')
  }
  if (wantStickers && stickerCount > MAX_STICKERS) throw bad(`At most ${MAX_STICKERS} stickers can be printed at once`)
  const rawGc = text(form.get('gc_code'))
  let gc = rawGc ? cleanGc(rawGc) : null
  // Start only after checking the actor, branch, state and local fields.
  // Nothing is uploaded or written until every required check succeeds.
  const [prior, announced, recipient] = await Promise.allSettled([
    tracking ? findParcel(admin, tracking, session) : null,
    tracking ? findPrealert(admin, tracking) : null,
    gc ? findCustomer(admin, gc) : null,
  ])
  const seen = readResult(prior)
  if (seen && (!batched || staging)) throw new Fail(409, 'This parcel was already received.', { code: 'duplicate_parcel', parcel: seen })
  const prealert = readResult(announced)
  let customer: any = null
  if (rawGc) {
    if (!gc) throw bad('GC customer code is not valid')
    customer = readResult(recipient)
    if (!customer) throw new Fail(404, `Customer ${gc} was not found`)
    gc = customer.gc_code || gc
  } else if (prealert && !text(form.get('customer_label'))) {
    // No code on the label: the number was registered in advance, so its owner is known.
    customer = await customerById(admin, String(prealert.customer.id))
    gc = customer?.gc_code || null
  }
  // A customer code can be reassigned while the camera is open or while a
  // receipt is offline. Never upload the old evidence to a different owner.
  const expectedCustomer = text(form.get('expected_customer_id'))
  if (origin === 'dubai' && ((expectedCustomer && customer?.id !== expectedCustomer) ||
      (customer?.is_active === false && (expectedCustomer || isReviewSession(session)))))
    throw new Fail(409, 'Scan customer changed. Check the customer again.', { code:'scan_customer_changed' })
  const label = customer ? text(customer.name) || gc || '' : text(form.get('customer_label'))
  if (!label) throw bad('GC customer code or customer name is required')
  if (label.length > 120) throw bad('Customer name must be at most 120 characters')
  const reviewedOwner = cleanGc(form.get('prealert_gc'))
  const confirmed = Boolean(prealertOk && reviewedOwner && prealert && reviewedOwner === cleanGc(prealert.customer.gc_code))
  if (!seen && prealert && !confirmed && !(customer && String(customer.id) === String(prealert.customer.id))) {
    throw new Fail(409, 'This parcel was registered in advance for another customer.', {
      code: 'prealert_other_customer', tracking_number: tracking, owner: { gc_code: prealert.customer.gc_code ?? null, name: prealert.customer.name ?? null },
    })
  }

  if (byPiece && !named && (!customer?.id || customer.is_active === false)) throw bad('Check photo customer')
  if (byPiece && (!batched || (staging && text(form.get('photo_offset')) === '0'))) {
    const conflict = await admin.rpc('cargo_photo_conflict_v1', { p_customer_id: customer?.id ?? null, p_tracks: tracks || [tracking] })
    if (conflict.error) throw conflict.error
    if (conflict.data) throw new Fail(409, conflict.data.duplicate
      ? 'This parcel was already received.' : 'Photo tracking belongs to another line or customer', {
        code: 'photo_conflict', index: conflict.data.index,
      })
  }
  const review = tracking ? scanEvidence(form,gc,readMethod) : null
  const prefix = `cargo/${loadId}/${origin}/${receivedOn}`
  const binding = { origin, received_on: receivedOn, customer_id: customer?.id ?? null, gc_code: gc, label, item_type: type,
    tracking, boxes, pieces, weight: dubaiKg, cbm, carrier, read_method: readMethod, stickers: wantStickers,
    review, prealert_gc: reviewedOwner, prealert_ok: prealertOk,
    ...(named ? { named_customer: true } : {}), ...(split ? { photo_split: true } : {}), ...(byPiece ? { photo_pieces: true } : {}), ...(tracks ? { photo_key: await snapshotKey(tracks) } : {}) }
  const batch: PhotoBatch | null = photoBatch && photoTotal ? {
    p_batch: photoBatch, p_actor: staff.id, p_load_id: loadId, p_total: photoTotal, p_binding: binding,
  } : null
  if (staging && batch) return savePhotoPart(admin, form, batch, prefix)
  if (seen && batch) {
    // A tracked receipt can already exist when only its final response was lost.
    const previous = await admin.rpc('cargo_photo_stage_v1', { ...batch, p_offset: 0, p_photos: [] })
    if (previous.error) throw previous.error
    if (!previous.data?.item_id) throw new Fail(409, 'This parcel was already received.', { code: 'duplicate_parcel', parcel: seen })
  }
  const rate = await listedPrice(admin, customer?.id ?? null, origin, mode, type)
  const args = {
    ...(tracking ? { p_review: review, p_prealert_id: prealert?.id ?? null, p_confirmed: confirmed } : {}),
    p_customer_id: customer?.id ?? null, p_gc_code: gc, p_label: label, p_item_type: type,
    p_boxes: boxes, p_pieces: pieces, p_dubai_weight_kg: dubaiKg, p_cbm: cbm, p_received_on: receivedOn,
    p_rate_usd_per_kg: rate, p_tracking: tracking, p_carrier: carrier, p_read_method: readMethod,
    ...(session ? { p_session: session } : {}),
  }
  let item: any, count: number
  const receipt = (photos: number) => ({ boxes, pieces, photos, tracking,
    lineTotals: byPiece, parcels: byPiece ? distinct || 1 : undefined })
  if (batch) {
    const { data, error } = tracks
      ? await admin.rpc('cargo_receive_photo_links_v1', { ...batch, p_args: args, p_photos: null, p_tracks: tracks })
      : await admin.rpc('cargo_photo_receive_v1', { ...batch, p_args: args })
    if (error) throw error
    if (!data?.item?.id || data.item.load_id !== loadId || typeof data.replayed !== 'boolean') throw new Error('Photo receipt missing')
    item = data.item
    count = batch.p_total
    if (data.replayed) return {
      ...(wantStickers ? await replayPhotoStickers(admin, batch, item, load, stickerCount, tracking) : {}),
      replayed: true, item: itemOut(item, can), load: loadOut(load, can), tracking_number: tracking,
      ...(tracks ? { photo_tracking: tracks } : {}),
      whatsapp_text: whatsappText('dubai', load, item, receipt(count)),
      customer: customer ? { id: customer.id, gc_code: gc, name: customer.name, whatsapp_phone: customer.whatsapp_phone || customer.phone || null } : null,
    }
  } else {
    const up = await uploadPhotos(admin, form, prefix, false)
    const { data, error } = tracks
      ? await admin.rpc('cargo_receive_photo_links_v1', {
        p_batch: crypto.randomUUID(), p_actor: staff.id, p_load_id: loadId, p_total: tracks.length,
        p_binding: binding, p_args: args, p_photos: up.photos, p_tracks: tracks,
      })
      : await admin.rpc(tracking ? 'cargo_receive_reviewed_v1' : 'cargo_receive_line_v2', {
        ...args, p_load_id: loadId, p_photos: up.photos, p_actor: staff.id,
      })
    item = tracks ? data?.item : Array.isArray(data) ? data[0] : data
    if (error || !item?.id) {
      // A network timeout may arrive after the DB committed. Remove
      // evidence only on a definite database rejection for a tracked photo.
      if (up.paths.length && (!(byPiece || bulk) || /^[A-Z0-9]{5}$/.test(error?.code ?? '')))
        await admin.storage.from(BUCKET).remove(up.paths)
      throw error || new Error('cargo_receive_line_v2 returned no row')
    }
    count = up.paths.length
  }
  const note = bulk
    ? { linked: Boolean(customer?.auth_user_id), queued: false, deferred: true }
    : await notifyCustomer(admin, item.directory_customer_id ?? null, `cargo:${item.id}:${origin}:${batch?.p_batch || crypto.randomUUID()}`, 'cargo_dubai_received',
      `کاڵاکانت لە ${ORIGIN_KU[origin]} وەرگیران`,
      [`بار ${iso(load.load_code)}`, MODE_KU[mode], iso(type), `${boxes} کارتۆن`, `${pieces} دانە`, count ? `${count} وێنە` : null, tracking ? iso(tracking) : null].filter(Boolean).join(' · '))
  // The goods are received either way; if the stickers fail, they can be printed from the line.
  let stickerSetOut: any = null, stickersFailed = false
  if (wantStickers) {
    try { stickerSetOut = await registerStickers(admin, staff, item, load, stickerCount, receivedOn, tracking, batch?.p_batch) }
    catch (err) { stickersFailed = true; console.error('[cargo-loads] stickers not registered', String((err as any)?.message ?? err)) }
  }
  // The number was registered for another customer: the goods go where staff said, and the number stays waiting for review.
  const prealertOut = prealert ? { id: prealert.id, matched: Boolean(customer && String(customer.id) === String(prealert.customer.id)),
    owner: { gc_code: prealert.customer.gc_code, name: prealert.customer.name } } : null
  await audit(admin, staff, 'dubai_received', item.id, { load_id: loadId, origin, mode, gc_code: gc, item_type: type, boxes, pieces, photos: count, tracking, read_method: tracking ? readMethod : null, stickers: stickerSetOut ? stickerCount - (tracking ? 1 : 0) : 0,
    ...(prealertOut ? { prealert: prealertOut.matched ? 'matched' : 'other_customer' } : {}), ...(bulk ? { bulk: true, session } : {}) })
  return {
    prealert: prealertOut,
    sticker_set: stickerSetOut, stickers_failed: stickersFailed,
    item: itemOut(item, can), load: loadOut(load, can),
    customer: customer ? { id: customer.id, gc_code: gc, name: customer.name, whatsapp_phone: customer.whatsapp_phone || customer.phone || null, whatsapp_group_name: customer.whatsapp_group_name || null, has_account: Boolean(customer.auth_user_id) } : null,
    notification: note, whatsapp_text: whatsappText('dubai', load, item, receipt(count)), tracking_number: tracking,
    ...(tracks ? { photo_tracking: tracks } : {}),
  }
}

// The end of a camera scan: one portal notice and one WhatsApp text for the
// parcels of the scan that this staff member put on the line. The phone sends
// the numbers it saved, and only those the scan received (each parcel keeps its
// scan's id) are counted, so no clock is trusted; sending the summary twice for
// the same scan changes nothing, as the notice has one key per scan.
const SUMMARY_MAX = 5000
const scanChanged = () => new Fail(409, 'Review the scan again.', { code: 'scan_changed' })

// The aggregate receipt view predates the Erbil registration flag on the line.
// Recheck the base row and load after pagination and before signing or notifying.
async function ensureCurrentDubaiLine(admin: any, item: any, load: any) {
  const [line, currentLoad] = await Promise.all([
    admin.from('cargo_load_items').select('updated_at,directory_customer_id,load_id,registered_in_erbil,erbil_arrived_at,delivered_at')
      .eq('id', item.id).maybeSingle(),
    getLoad(admin, load.id),
  ])
  if (line.error) throw line.error
  const latest = line.data
  if (!latest || latest.updated_at !== item.updated_at || latest.directory_customer_id !== item.directory_customer_id ||
      latest.load_id !== load.id || latest.registered_in_erbil || latest.erbil_arrived_at || latest.delivered_at ||
      currentLoad.status !== 'receiving' || currentLoad.registered_in_erbil || currentLoad.load_code !== load.load_code ||
      originOf(currentLoad) !== 'dubai' || modeOf(currentLoad) !== modeOf(load)) throw scanChanged()
}

// Review a single customer's contribution to this scan. Query by the receiving
// staff member and session, so omission of a tracking is as visible as an extra
// one. Default previews contain tracking numbers, never private Storage paths.
async function dubaiReview(admin: any, staff: any, body: any, session: string, trackings: string[],
  item: any, load: any, customer: any) {
  if (originOf(load) !== 'dubai' || !item.updated_at || load.id !== body.load_id ||
      load.status !== 'receiving' || load.registered_in_erbil ||
      item.erbil_arrived_at || item.delivered_at || itemType(body.item_type) !== item.item_type ||
      trackings.length !== body.trackings.length) throw scanChanged()
  if (item.directory_customer_id) {
    if (!customer || customer.is_active === false || customer.id !== item.directory_customer_id ||
        (body.directory_customer_id && customer.id !== body.directory_customer_id) ||
        !item.gc_code || body.gc_code !== item.gc_code || text(body.customer_label) ||
        (customer.gc_code && customer.gc_code !== item.gc_code)) throw scanChanged()
  } else if (item.gc_code || customer || body.gc_code || body.directory_customer_id || !text(body.customer_label) ||
      text(body.customer_label).toUpperCase() !== text(item.customer_label).toUpperCase()) throw scanChanged()

  const remaining = new Set(trackings)
  const paths = new Set(photoPaths(item.dubai_photos))
  const photos = new Map<string,string>()
  for (let from = 0; ; from += 500) {
    const r = await admin.from('cargo_parcels').select('tracking_number,photo_path,gc_code,load_id,directory_customer_id,kind')
      .eq('item_id', item.id).eq('created_by', staff.id).eq('receive_session', session)
      .order('tracking_number').range(from, from + 499)
    if (r.error) throw r.error
    for (const p of r.data ?? []) {
      if (p.kind !== 'carrier' || p.load_id !== load.id || (p.gc_code ?? null) !== (item.gc_code ?? null) ||
          (p.directory_customer_id ?? null) !== (item.directory_customer_id ?? null) ||
          !remaining.delete(p.tracking_number)) throw scanChanged()
      if (p.photo_path) {
        if (!paths.delete(p.photo_path)) throw scanChanged()
        photos.set(p.tracking_number, p.photo_path)
      }
    }
    if ((r.data ?? []).length < 500) break
  }
  if (remaining.size) throw scanChanged()
  // This revision is an optimistic concurrency check. Authentication, origin
  // permission and parcel ownership are independently verified on both calls.
  const review_key = await snapshotKey([staff.id, session, item.id, item.updated_at, item.item_type,
    item.boxes, item.pieces, item.packed_parcels, item.shared, item.physical_boxes, item.gc_code, item.customer_label,
    customer?.id, customer?.name, customer?.auth_user_id, load.id, load.load_code, load.mode, trackings, [...photos]])
  return { review_key, photos }
}

async function receiveSummary(admin: any, staff: any, can: Caps, body: any, preview = false) {
  if (!can.origins.length) throw forbidden('Only warehouse staff of the origin can receive goods')
  const id = uuid(body.item_id, 'Line')
  const session = sessionId(body.session)
  if (!session) throw bad('Scan session is required')
  const sent: unknown[] = Array.isArray(body.trackings) ? body.trackings : []
  if (!sent.length || sent.length > SUMMARY_MAX) throw bad(`Send the parcel numbers of this scan (1 to ${SUMMARY_MAX})`)
  const trackings = [...new Set(sent.map((t: unknown) => trackingText(t)).filter((t: string) => TRACKING.test(t)))]
  const item = await getItem(admin, id)
  const load = await getLoad(admin, item.load_id)
  const origin = originOf(load), mode = modeOf(load)
  if (!can.origins.includes(origin)) throw forbidden(`Only ${origin} warehouse staff can receive goods into this load`)
  // Dubai final-review clients use the UUIDv8 application tag 8dba. Even a
  // previously loaded tab replaying such a session cannot auto-send a summary.
  // Keep the existing UUIDv4 contract for scanners already operating at rollout.
  const reviewing = preview || isReviewSession(session) || body.review_key !== undefined
  const customer = item.directory_customer_id ? await customerById(admin, String(item.directory_customer_id)) : null
  const checked = reviewing ? await dubaiReview(admin, staff, body, session, trackings, item, load, customer) : null
  if (preview) await ensureCurrentDubaiLine(admin, item, load)
  // Open exactly one label on demand. The path is taken from this operator’s
  // verified scan, never from the device or a different receipt for this GC.
  if (body.photo_tracking !== undefined) {
    const path = checked?.photos.get(body.photo_tracking)
    if (!preview || !path || !checked || checked.review_key !== body.review_key) throw scanChanged()
    const url = (await signPaths(admin, [path], 120)).get(path)
    if (!url) throw new Fail(503, 'Photo unavailable')
    return { review_key: checked.review_key, photo_tracking: body.photo_tracking, photo_url: url, item_id:id }
  }
  const review = checked ? {review_key: checked.review_key, photo_trackings:[...checked.photos.keys()]} : null
  if (preview) return {
    ...review, parcels: trackings.length, item: itemOut(item, can), load: loadOut(load, can),
    customer: customer ? { id: customer.id, gc_code: item.gc_code, name: customer.name, has_account: Boolean(customer.auth_user_id) } : null,
  }
  if (review && review.review_key !== body.review_key) throw scanChanged()
  let parcels = review ? trackings.length : 0
  if (!review) for (const part of chunks(trackings, 150)) {
    const r = await admin.from('cargo_parcels').select('tracking_number').eq('item_id', id).eq('created_by', staff.id).eq('receive_session', session).in('tracking_number', part)
    if (r.error) throw r.error
    parcels += (r.data ?? []).length
  }
  let waiting: number | null = null
  if (customer) {
    const w = await admin.from('cargo_prealerts').select('id').eq('directory_customer_id', customer.id).eq('origin', origin).eq('status', 'waiting').range(0, 1999)
    if (w.error) throw w.error
    waiting = (w.data ?? []).length
  }
  if (review) await ensureCurrentDubaiLine(admin, item, load)
  const note = parcels
    ? await notifyCustomer(admin, item.directory_customer_id ?? null, `cargo:${item.id}:${origin}:scan:${session}`, 'cargo_dubai_received',
      `${parcels} پارسێلت لە ${ORIGIN_KU[origin]} وەرگیران`,
      [`بار ${iso(load.load_code)}`, MODE_KU[mode], iso(item.item_type), `${parcels} پارسێل`, scanTotal(item)].filter(Boolean).join(' · '),
      review ? customer?.auth_user_id ?? null : undefined)
    : { linked: Boolean(customer?.auth_user_id), queued: false }
  // The notice is what this summary is for: if it could not be saved, the phone is told so and
  // sends the summary again. The key is the scan's, so the customer still gets one notice.
  if (parcels && note.linked && !note.queued) throw new Fail(503, 'The customer notice could not be saved. Send the summary again.', { code: 'notice_not_saved' })
  if (parcels) await audit(admin, staff, 'dubai_scan_summary', item.id, { load_id: load.id, origin, parcels, session, notified: note.queued })
  return {
    ...(review || {}), parcels, prealerts_waiting: waiting, notification: note,
    whatsapp_text: parcels ? whatsappText('dubai', load, item, { parcels }) : null,
    item: itemOut(item, can), load: loadOut(load, can),
    customer: customer ? { id: customer.id, gc_code: customer.gc_code ?? (review ? item.gc_code : null), name: customer.name, whatsapp_phone: customer.whatsapp_phone || customer.phone || null, whatsapp_group_name: customer.whatsapp_group_name || null, has_account: Boolean(customer.auth_user_id) } : null,
  }
}

// What the customer reads once goods have a weight (or CBM) in Erbil, with the amount when there is a price.
function arrivalBody(load: any, item: any) {
  const byCbm = unitOf(item.billing_unit ? item : load) === 'cbm'
  const qty = byCbm ? item.cbm : item.weight_kg
  const priced = qty !== null && qty !== undefined && item.rate_usd_per_kg !== null && item.rate_usd_per_kg !== undefined
  return [`بار ${iso(load.load_code)} · ${iso(item.item_type)} · ${lineQuantity(item)}`, item.weight_kg !== null && item.weight_kg !== undefined ? iso(`${fmt(item.weight_kg)} kg`) : null,
    byCbm && item.cbm !== null && item.cbm !== undefined ? iso(`${fmt3(item.cbm)} CBM`) : null,
    priced ? iso(`${fmt(item.amount_usd)}$ (${fmt(Math.round(Number(item.amount_usd) * Number(load.fx_iqd_per_usd ?? 1680)))} IQD)`) : null].filter(Boolean).join(' · ')
}

// Weighing in Erbil: one save records the arrival and the weight (or CBM), fills in a price that is still
// missing and tells the customer. A price someone already set is never replaced.
async function erbilArrive(admin: any, staff: any, can: Caps, form: FormData) {
  if (!can.erbil) throw forbidden('Only Erbil warehouse staff can record arrivals')
  const id = uuid(form.get('item_id'), 'Line')
  const before = await getItem(admin, id)
  const weight = decimal(form.get('weight_kg'), 'Weight', 100000)
  const cbm = cbmValue(form.get('cbm'))
  const typed = decimal(form.get('rate_usd_per_kg'), 'Price', 10000)
  if (typed !== null && !can.rates) throw forbidden()
  if (weight === null && cbm === null && !before.weight_kg && !before.cbm && !form.getAll('photos').some((x) => x instanceof File && x.size > 0)) throw bad('Enter the weight or add photos')
  if (weight === 0 || cbm === 0) throw bad('Weight and CBM must be more than 0')
  const current = await getLoad(admin, before.load_id)
  if (current.status === 'closed') throw new Fail(409, 'This load is closed. Reopen it first.', { code: 'load_closed' })
  const price = typed ?? (before.rate_usd_per_kg != null ? null
    : await listedPrice(admin, before.directory_customer_id ?? null, originOf(current), modeOf(current), before.item_type))
  const tracks = photoTracks(form, form.getAll('photos').length, true)
  if (tracks && checkedPhotos(form, true).files.length !== tracks.length) throw bad('Invalid photo tracking')
  const up = await uploadPhotos(admin, form, `cargo/${before.load_id}/erbil/${new Date().toISOString().slice(0, 10)}`, false)
  if (price !== null) {
    const set = admin.from('cargo_load_items').update({ rate_usd_per_kg: price, updated_by: staff.id }).eq('id', id)
    const r = await (typed === null ? set.is('rate_usd_per_kg', null) : set)
    if (r.error) { if (up.paths.length) await admin.storage.from(BUCKET).remove(up.paths); throw r.error }
  }
  const arrival = { p_item_id: id, p_weight_kg: weight, p_cbm: cbm, p_photos: up.photos, p_actor: staff.id }
  const { data, error } = tracks
    ? await admin.rpc('cargo_erbil_photo_links_v1', { ...arrival, p_tracks: tracks })
    : await admin.rpc('cargo_erbil_arrival_v2', arrival)
  if (error) {
    if (up.paths.length && (!tracks || /^[A-Z0-9]{5}$/.test(error.code ?? '')))
      await admin.storage.from(BUCKET).remove(up.paths)
    throw error
  }
  const stored = Array.isArray(data) ? data[0] : data
  if (!stored?.id) { if (up.paths.length) await admin.storage.from(BUCKET).remove(up.paths); throw new Error('cargo_erbil_arrival_v2 returned no row') }
  const item = withPacking(stored,before)
  const [load, contact] = await Promise.all([getLoad(admin, item.load_id), directoryCustomer(admin, item.directory_customer_id ?? null)])
  const byCbm = unitOf(item.billing_unit ? item : load) === 'cbm'
  const qty = byCbm ? item.cbm : item.weight_kg
  // One notice per line. Goods that had already arrived get another only when their weight, CBM or price really
  // changed, so a repeated save stays quiet and a corrected amount never does.
  const was = byCbm ? before.cbm : before.weight_kg
  const changed = Boolean(before.erbil_arrived_at) && qty != null && (was == null || Number(was) !== Number(qty)
    || (price !== null && Number(before.rate_usd_per_kg ?? NaN) !== price))
  const key = `cargo:${item.id}:erbil` + (changed ? `:${crypto.randomUUID()}` : '')
  const note = await notifyCustomer(admin, item.directory_customer_id ?? null, key, 'cargo_erbil_arrived', 'وردەکاریی کاڵاکەت لە کۆگای هەولێر نوێ کرایەوە', arrivalBody(load, item))
  await audit(admin, staff, 'erbil_arrived', id, { weight_kg: weight, cbm, photos: up.paths.length,
    ...(changed ? { previous: was ?? null } : {}), ...(price !== null ? { price: typed === null ? 'list' : 'typed' } : {}) })
  const shareItem = { ...item, boxes:physical(item) + Number(item.shared || 0), rate_usd_per_kg:can.money ? item.rate_usd_per_kg : null }
  return { item: itemOut(item, can), load: loadOut(load, can), notification: note, whatsapp_text: whatsappText('erbil', load, shareItem),
    customer: contact && { whatsapp_phone: contact.whatsapp_phone, has_account: contact.has_account } }
}

// Change just the mix of a Dubai intake line before dispatch, without
// replacing waybills, weights or photos. The database locks the load first.
async function splitUnits(admin: any, staff: any, can: Caps, body: any) {
  if (!can.origins.includes('dubai')) throw forbidden()
  const id = uuid(body.id, 'Line')
  const loadId = uuid(body.load_id, 'Load')
  if (![body.boxes, body.pieces].every(Number.isSafeInteger)) throw bad('Check photo quantities and stickers')
  const boxes = wholeNumber(body.boxes, 'Boxes', 9999)!
  const pieces = wholeNumber(body.pieces, 'Pieces', 99999)!
  if (!boxes && !pieces) throw bad('Enter the number of boxes or pieces')
  const load = await getLoad(admin, loadId)
  if (originOf(load) !== 'dubai') throw forbidden()
  if (load.status !== 'receiving' || load.registered_in_erbil)
    throw new Fail(409, 'This load is no longer receiving goods.', { code: 'load_not_receiving' })
  const item = await getItem(admin, id)
  if (item.load_id !== loadId || !item.updated_at || body.expected_updated_at !== item.updated_at ||
      item.registered_in_erbil || item.erbil_arrived_at || item.delivered_at || Number(item.packed_parcels) > 0 ||
      boxes + pieces !== Number(item.boxes) + Number(item.pieces))
    throw new Fail(409, 'Parcel counts changed. Reopen the line.', { code: 'split_changed' })
  const { data, error } = await admin.rpc('cargo_split_units_v1', {
    p_actor: staff.id, p_load_id: loadId, p_item_id: id, p_expected: item.updated_at, p_boxes: boxes, p_pieces: pieces,
  })
  if (error) throw error
  if (data?.id !== id || data.load_id !== loadId || data.boxes !== boxes || data.pieces !== pieces ||
      data.directory_customer_id !== item.directory_customer_id || data.gc_code !== item.gc_code ||
      data.customer_label !== item.customer_label || !data.updated_at) throw new Error('Split not confirmed')
  return { item: itemOut(data, can), whatsapp_text: whatsappText('dubai', load, data, { lineTotals: true }) }
}

async function updateItem(admin: any, staff: any, can: Caps, body: any) {
  const id = uuid(body.id, 'Line')
  const item = await getItem(admin, id)
  const load = await getLoad(admin, item.load_id)
  const patch: Record<string, unknown> = {}
  const need = (ok: boolean) => { if (!ok) throw forbidden() }
  const closed = load.status === 'closed'
  const dubaiCounts = originOf(load) === 'dubai' && (has(body, 'boxes') || has(body, 'pieces'))
  const countsChanged = () => new Fail(409, 'Parcel counts changed. Reopen the line.', { code: 'split_changed' })
  if (has(body, 'dubai_weight_kg')) {
    need(atOrigin(can, load) || can.rates)
    if (Object.keys(body).some(k => !['id', 'dubai_weight_kg', 'expected_updated_at'].includes(k)))
      throw bad('Save origin weight separately')
    const conflict = () => new Fail(409, 'Origin weight changed. Reopen the line.')
    if (load.status !== 'receiving' || load.registered_in_erbil || item.registered_in_erbil || item.erbil_arrived_at || item.delivered_at
        || !item.updated_at || body.expected_updated_at !== item.updated_at) throw conflict()
    // A concurrent receipt may add cartons and kg between the read and
    // write. Keep the original timestamp precision in the database filter.
    const { data, error } = await admin.from('cargo_load_items')
      .update({ dubai_weight_kg: originWeight(body.dubai_weight_kg), updated_by: staff.id })
      .eq('id', id).eq('load_id', load.id).eq('updated_at', item.updated_at).select('*').maybeSingle()
    if (error) throw error
    if (!data) throw conflict()
    await audit(admin, staff, 'line_updated', id, { fields: ['dubai_weight_kg'] })
    return { item: itemOut(data, can) }
  }
  if (has(body, 'boxes') || has(body, 'pieces') || has(body, 'item_type') || has(body, 'customer_label')) {
    need(atOrigin(can, load) || can.rates)
    if (closed) throw new Fail(409, 'This load is closed. Reopen it first.')
    if (has(body, 'boxes')) patch.boxes = wholeNumber(body.boxes, 'Boxes', 9999)
    if (has(body, 'pieces')) patch.pieces = wholeNumber(body.pieces, 'Pieces', 99999)
    if (dubaiCounts) {
      // A carrier receipt can only be repartitioned via split_units. Sticker
      // and manual lines retain the quantity editor until a waybill arrives.
      const carrier = await admin.from('cargo_parcels').select('item_id').eq('item_id', id).eq('kind', 'carrier').limit(1)
      if (carrier.error) throw carrier.error
      if (!Array.isArray(carrier.data) || carrier.data.length || !item.updated_at) throw countsChanged()
    }
    if (has(body, 'item_type')) patch.item_type = itemType(body.item_type)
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
  if (has(body, 'cbm')) {
    need(can.erbil || can.rates || atOrigin(can, load))
    if (closed) throw new Fail(409, 'This load is closed. Reopen it first.')
    patch.cbm = cbmValue(body.cbm)
  }
  if (has(body, 'rate_usd_per_kg')) {
    need(can.rates)
    if (closed) throw new Fail(409, 'This load is closed. Reopen it first.')
    patch.rate_usd_per_kg = decimal(body.rate_usd_per_kg, unitOf(load) === 'cbm' ? 'Price per CBM' : 'Price per kg', 10000)
  }
  if (has(body, 'payment_status')) {
    need(can.money)
    const s = text(body.payment_status)
    if (!['unpaid', 'partial', 'paid'].includes(s)) throw bad('Payment status must be unpaid, partial or paid')
    patch.payment_status = s
  }
  if (has(body, 'delivery_driver')) {
    need(can.deliver || can.rates)
    patch.delivery_driver = shortText(body.delivery_driver, 'Driver', 80)
  }
  // Field staff hand goods over with a photo (action "deliver"); setting the
  // date by hand is a manager's correction.
  if (has(body, 'delivered')) {
    need(can.rates)
    patch.delivered_at = body.delivered === true ? (item.delivered_at || new Date().toISOString()) : null
    patch.delivered_by = body.delivered === true ? (item.delivered_by || staff.id) : null
  }
  if (has(body, 'notes')) patch.notes = shortText(body.notes, 'Notes', 1000)
  if (!Object.keys(patch).length) throw bad('Nothing to change')
  patch.updated_by = staff.id
  // The cartons follow the line. Goods taken back are in the store again: their cartons are freed first,
  // so a failed save can be repeated. Packed cartons are kept in step by the database.
  const cartons = async (at: unknown, by: unknown) => {
    const q = admin.from('cargo_parcels').update({ delivered_at: at, delivered_by: by }).eq('item_id', id).is('packed_carton_id', null)
    const r = await (at ? q.is('delivered_at', null) : q.not('delivered_at', 'is', null))
    if (r?.error) throw r.error
  }
  if (patch.delivered_at === null) await cartons(null, null)
  const write = admin.from('cargo_load_items').update(patch).eq('id', id)
  // Do not overwrite a receipt that landed after the carrier lookup.
  const { data, error } = dubaiCounts
    ? await write.eq('load_id', load.id).eq('updated_at', item.updated_at).select('*').maybeSingle()
    : await write.select('*').single()
  if (error) throw error
  if (dubaiCounts && !data) throw countsChanged()
  if (patch.delivered_at) await cartons(patch.delivered_at, patch.delivered_by)
  if (patch.delivered_at === null) {
    const rm = await admin.from('customer_notifications').delete().eq('event_key', `cargo:${id}:delivered`)
    if (rm?.error) console.error('cargo-loads notice cleanup failed', rm.error.message)
  }
  await audit(admin, staff, 'line_updated', id, { fields: Object.keys(patch).filter((k) => k !== 'updated_by') })
  return { item: itemOut(data, can) }
}

// Several lines at once without a photo: a manager's correction. Field staff
// use "deliver", which needs a photo of the hand-over.
async function markDelivered(admin: any, staff: any, can: Caps, body: any) {
  if (!can.rates) throw forbidden('Only managers can mark goods delivered without a photo')
  const ids = Array.isArray(body.item_ids) ? [...new Set(body.item_ids.map((v: unknown) => uuid(v, 'Line')))] : []
  if (!ids.length || ids.length > 200) throw bad('Choose 1 to 200 lines')
  const driver = shortText(body.delivery_driver, 'Driver', 80)
  const { data: rows, error } = await admin.from('gc_erbil_receipt_lines').select(HANDOVER_FIELDS).in('id', ids)
  if (error) throw error
  if ((rows ?? []).length !== ids.length) throw new Fail(404, 'Line not found')
  const shape = handoverLines(rows)
  if ((rows ?? []).some((r: any) => !r.erbil_arrived_at)) throw new Fail(409, 'Goods must arrive in Erbil before delivery')
  const at = new Date().toISOString()
  await checkHandOver(admin,rows)
  const patch: Record<string, unknown> = { delivered_at: at, delivered_by: staff.id, updated_by: staff.id }
  if (driver) patch.delivery_driver = driver
  const r = await admin.from('cargo_load_items').update(patch).in('id', ids).is('delivered_at', null).select('*')
  if (r.error) throw r.error
  const updated = (r.data ?? []).map(shape)
  if (updated.length) {
    const pr = await admin.from('cargo_parcels').update({ delivered_at: at, delivered_by: staff.id }).in('item_id', updated.map((i: any) => i.id)).is('delivered_at', null)
    if (pr?.error) throw pr.error
  }
  for (const item of updated) {
    await notifyCustomer(admin, item.directory_customer_id ?? null, `cargo:${item.id}:delivered`, 'cargo_delivered', 'کاڵاکانت گەیەندران',
      `${iso(item.item_type)} · ${lineQuantity(item)}${item.delivery_driver ? ` · ${iso(item.delivery_driver)}` : ''}`)
  }
  await audit(admin, staff, 'delivered', ids[0] as string, { count: updated.length, driver })
  return { delivered: updated.length, items: updated.map((i: any) => itemOut(i, can)) }
}

// Never look up a correction target by the reusable carrier number alone.
// The database rechecks the original tuple and revision under the receiving lock.
async function trackingContext(admin: any, staff: any, can: Caps, body: any) {
  if (!can.origins.length) throw forbidden()
  const loadId = uuid(body.load_id, 'Load'), itemId = uuid(body.item_id, 'Line'), parcelId = uuid(body.parcel_id, 'Parcel')
  const tracking = body.tracking_number
  if (typeof tracking !== 'string' || !TRACKING.test(tracking)
      || typeof body.expected_updated_at !== 'string' || !body.expected_updated_at) throw bad('Invalid tracking correction')
  const load = await getLoad(admin, loadId)
  if (!atOrigin(can, load)) throw forbidden()
  const item = await getItem(admin, itemId)
  if (item.load_id !== loadId || item.updated_at !== body.expected_updated_at)
    throw new Fail(409, 'Refresh the parcel list before continuing.', { code: 'tracking_changed' })
  if (load.status !== 'receiving' || load.shipped_at || load.arrived_at || load.closed_at || load.registered_in_erbil
      || item.registered_in_erbil || item.erbil_arrived_at || item.delivered_at)
    throw new Fail(409, 'This parcel is no longer eligible for correction.', { code: 'tracking_locked' })
  return { item, loadId, itemId, parcelId, tracking, args: {
    p_actor: staff.id, p_load_id: loadId, p_item_id: itemId, p_parcel_id: parcelId, p_tracking: tracking,
    p_expected_updated_at: item.updated_at
  } }
}

async function replaceTracking(admin: any, staff: any, can: Caps, body: any) {
  const next = body.replacement
  if (!can.origins.length) throw forbidden()
  if (body.adjust !== undefined || typeof next !== 'string' || !TRACKING.test(next) ||
      /^(GCN?[-_]|GC[0-9]+$|GCBIN|M[0-9]{12,16}$|C[0-9]{13,17}$)/.test(next) ||
      next === body.tracking_number) throw bad('Invalid replacement number')
  const {item, loadId, itemId, parcelId, tracking, args} = await trackingContext(admin, staff, can, body)
  const {data, error} = await admin.rpc('cargo_replace_tracking_v1', {...args, p_replacement:next})
  if (error) throw error
  if (data?.replaced_id !== parcelId || data.previous !== tracking || data.tracking_number !== next ||
      data.item_id !== itemId || data.load_id !== loadId || data.boxes !== item.boxes || data.pieces !== item.pieces)
    throw new Error('Incomplete tracking replacement')
  return data
}

async function removeTracking(admin: any, staff: any, can: Caps, body: any) {
  const adjust = body.adjust
  if (!can.origins.length) throw forbidden()
  if (body.replacement !== undefined || !['none','boxes','pieces'].includes(adjust)) throw bad('Invalid tracking correction')
  const {item, loadId, itemId, parcelId, tracking, args} = await trackingContext(admin, staff, can, body)
  const { data, error } = await admin.rpc('cargo_remove_tracking_v1', {...args, p_adjust:adjust})
  if (error) throw error
  if (data?.removed_id !== parcelId || data.tracking_number !== tracking || data.item_id !== itemId || data.load_id !== loadId
      || data.boxes !== item.boxes - Number(adjust === 'boxes') || data.pieces !== item.pieces - Number(adjust === 'pieces'))
    throw new Error('Incomplete tracking correction')
  return data
}

async function deleteItem(admin: any, staff: any, can: Caps, body: any) {
  const id = uuid(body.id, 'Line')
  const item = await getItem(admin, id)
  const load = await getLoad(admin, item.load_id)
  if (!((atOrigin(can, load) && load.status === 'receiving') || (can.rates && load.status !== 'closed'))) throw forbidden('Lines can be removed while the load is receiving, or by a manager before it is closed')
  const { data, error } = await admin.from('cargo_load_items').delete().eq('id', id).select('id,registered_in_erbil')
  if (error) throw error
  // Goods entered in Erbil by mistake never arrived: the customer should not keep reading that they did.
  if (data?.[0]?.registered_in_erbil) {
    const rm = await admin.from('customer_notifications').delete().ilike('event_key', `cargo:${id}:erbil%`)
    if (rm?.error) console.error('cargo-loads notice cleanup failed', rm.error.message)
  }
  const paths = [...photoPaths(item.dubai_photos), ...photoPaths(item.erbil_photos)]
  for (const part of chunks(paths, 100)) {
    const rm = await admin.storage.from(BUCKET).remove(part)
    if (rm?.error) console.error('cargo-loads photo cleanup failed', rm.error.message)
  }
  await audit(admin, staff, 'line_deleted', id, { load_id: item.load_id, customer_label: item.customer_label, item_type: item.item_type })
  return { deleted: id }
}

// A blank rate is never zero or a request to delete a customer price.
// Accept both local keyboards. Reject extra precision rather than rounding
// a non-zero freight cost down to a free service.
function requiredRate(value: unknown, label: string) {
  const raw = typeof value === 'string' || typeof value === 'number' ? text(value) : ''
  if (!raw) throw bad(label + ' is required')
  const normalized = raw.replace(EASTERN_DIGITS, c => String(c.charCodeAt(0) & 15)).replace(/[,٫]/, '.')
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(normalized) || Number(normalized) >= 10000)
    throw bad('Enter a rate from 0 to 9999.99 with up to two decimal places')
  return Number(normalized)
}

async function saveRate(admin: any, staff: any, can: Caps, body: any) {
  if (!can.rates) throw forbidden('Only managers and accountants can change prices')
  const r0 = route(body.origin, body.mode)
  const type = itemType(body.item_type)
  const sell = requiredRate(body.sell_usd_per_kg, 'Price per unit')
  const carrier = requiredRate(body.carrier_usd_per_kg, 'Carrier price per unit')
  const row: Record<string, unknown> = { origin: r0.origin, mode: r0.mode, item_type: type, sell_usd_per_kg: sell, carrier_usd_per_kg: carrier, updated_by: staff.id }
  if (has(body, 'sort_order')) row.sort_order = wholeNumber(body.sort_order, 'Order', 9999, 100)
  if (has(body, 'is_active')) row.is_active = body.is_active !== false
  // "Add" must never overwrite a rate (including a normalized alias).
  if (body.create_only === true) {
    const { error } = await admin.from('cargo_rate_card').insert(row)
    if (error?.code === '23505') throw new Fail(409, 'This goods type already has a rate')
    if (error) throw error
  } else if (has(body, 'expected_price') || has(body, 'expected_cost')) {
    // Match the two amounts on the original sheet in the write itself.
    const previous = requiredRate(body.expected_price, 'Current price')
    const cost = requiredRate(body.expected_cost, 'Current cost')
    const { data, error } = await admin.from('cargo_rate_card').update(row)
      .eq('origin', r0.origin).eq('mode', r0.mode).eq('item_type', type)
      .eq('sell_usd_per_kg', previous).eq('carrier_usd_per_kg', cost).select('item_type').maybeSingle()
    if (error) throw error
    if (!data) throw new Fail(409, 'Rate changed. Reload rates before saving.')
  } else {
    const { error } = await admin.from('cargo_rate_card').upsert(row, { onConflict: 'origin,mode,item_type' })
    if (error) throw error
  }
  await audit(admin, staff, 'rate_saved', type, { origin: r0.origin, mode: r0.mode, sell_usd_per_kg: sell, carrier_usd_per_kg: carrier })
  return rates(admin, can, r0.origin, r0.mode)
}

async function saveCustomerRate(admin: any, staff: any, can: Caps, body: any) {
  if (!can.rates) throw forbidden('Only managers and accountants can change prices')
  const r0 = route(body.origin, body.mode)
  const type = itemType(body.item_type)
  const sell = requiredRate(body.sell_usd_per_kg, 'Price per unit')
  let customerId = text(body.directory_customer_id)
  if (!UUID.test(customerId)) {
    const gc = cleanGc(body.gc_code)
    if (!gc) throw bad('GC customer code is required')
    const c = await findCustomer(admin, gc)
    if (!c) throw new Fail(404, `Customer ${gc} was not found`)
    customerId = c.id
  }
  const row = { directory_customer_id: customerId, origin: r0.origin, mode: r0.mode, item_type: type, sell_usd_per_kg: sell, updated_by: staff.id }
  if (body.expected_price === null) {
    const { error } = await admin.from('cargo_customer_rates').insert(row)
    if (error?.code === '23505') throw new Fail(409, 'Customer rate already exists')
    if (error) throw error
  } else if (has(body, 'expected_price')) {
    const previous = requiredRate(body.expected_price, 'Current price')
    const { data, error } = await admin.from('cargo_customer_rates').update(row)
      .eq('directory_customer_id', customerId).eq('origin', r0.origin).eq('mode', r0.mode)
      .eq('item_type', type).eq('sell_usd_per_kg', previous).select('directory_customer_id').maybeSingle()
    if (error) throw error
    if (!data) throw new Fail(409, 'Customer rate changed. Reload rates before saving.')
  } else {
    const { error } = await admin.from('cargo_customer_rates').upsert(row, { onConflict: 'directory_customer_id,origin,mode,item_type' })
    if (error) throw error
  }
  await audit(admin, staff, 'customer_rate_saved', customerId, { origin: r0.origin, mode: r0.mode, item_type: type, sell_usd_per_kg: sell })
  return rates(admin, can, r0.origin, r0.mode)
}

// Remove exactly the customer price the operator saw and confirmed.
// A stale screen or missing route must not remove a different rate.
async function removeCustomerRate(admin: any, staff: any, can: Caps, body: any) {
  if (!can.rates) throw forbidden('Only managers and accountants can change prices')
  if (!text(body.origin) || !text(body.mode)) throw bad('Route is required')
  const { origin, mode } = route(body.origin, body.mode)
  const customerId = uuid(body.directory_customer_id, 'Customer')
  const type = text(body.item_type)
  if (!ITEM_TYPE.test(type)) throw bad('Goods type is required')
  const expected = requiredRate(body.expected_price, 'Current price')
  const { data, error } = await admin.from('cargo_customer_rates').delete()
    .eq('directory_customer_id', customerId).eq('origin', origin).eq('mode', mode)
    .eq('item_type', type).eq('sell_usd_per_kg', expected).select('directory_customer_id').maybeSingle()
  if (error) throw error
  if (!data) throw new Fail(409, 'Customer rate changed. Reload rates before removing it.')
  await audit(admin, staff, 'customer_rate_removed', customerId, { origin, mode, item_type: type, sell_usd_per_kg: expected })
  return rates(admin, can, origin, mode)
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
  const card = new Map<string, number>((await rateCard(admin, originOf(load), modeOf(load))).map((r: any) => [r.item_type, Number(r.sell_usd_per_kg)]))
  const ids = [...new Set((rows ?? []).map((r: any) => r.directory_customer_id).filter(Boolean))]
  const own = new Map<string, number>()
  if (ids.length) {
    const r = await admin.from('cargo_customer_rates').select('directory_customer_id,item_type,sell_usd_per_kg').eq('origin', originOf(load)).eq('mode', modeOf(load)).in('directory_customer_id', ids)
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

// ---------- cartons: Erbil check-in ----------
// One registered code per carton (a courier label or a GC sticker). A line
// expects as many cartons as were counted at the origin; cartons that came
// without any code cannot be scanned and are shown as "unlabelled".
const PARCEL_COLUMNS = 'tracking_number,kind,carton_no,carton_total,item_id,load_id,erbil_scanned_at,delivered_at,packed_carton_id,packed_code,packed_count,packed_anchor,sealed_at'
async function parcelsWhere(admin: any, column: 'load_id' | 'item_id', value: string | string[], columns = PARCEL_COLUMNS) {
  const out: any[] = []
  for (let from = 0; ; from += 1000) {
    let q = admin.from('gc_cargo_packing_rows').select(columns)
    q = Array.isArray(value) ? q.in(column, value) : q.eq(column, value)
    const r = await q.order('created_at').order('id').range(from, from + 999)
    if (r.error) throw r.error
    out.push(...(r.data ?? []))
    if ((r.data ?? []).length < 1000) break
  }
  return out
}
export function cartonProgress(item: any, parcels: any[]) {
  const boxes = new Map<string, any>()
  const loose = []
  let packed = 0
  for (const p of parcels) {
    if (!p.packed_carton_id) { loose.push(p); continue }
    packed++
    if (!p.packed_code) throw packingChanged()
    boxes.set(p.packed_carton_id, { ...p, kind: 'packed', tracking_number: p.packed_code, carton_no: null, carton_total: null })
  }
  // A carton shared by two product lines is required on both lines but
  // contributes only once to the combined load/customer totals.
  const shared = [...boxes.values()].filter(p => p.packed_anchor !== item.id).length
  const labels = loose.concat([...boxes.values()])
  const scanned = labels.filter((p) => p.erbil_scanned_at).length
  const expected = Math.max(Number(item?.boxes || 0) - packed + boxes.size, labels.length)
  return {
    ...(packed ? { packed_parcels: packed, packed_cartons: boxes.size, shared,
      physical_boxes: Math.max(loose.filter(p => p.kind === 'sticker').length, Number(item?.boxes || 0) - packed) + boxes.size - shared } : {}),
    expected, registered: labels.length,
    in_erbil: Math.min(scanned, expected),
    delivered: labels.filter((p) => p.delivered_at).length,
    missing: Math.max(0, expected - scanned),
    unlabelled: Math.max(0, expected - labels.length),
    complete: expected > 0 && scanned >= expected,
    not_scanned: labels.filter((p) => !p.erbil_scanned_at).slice(0, 60).map((p) => ({
      code: p.tracking_number, kind: p.kind === 'packed' || p.kind === 'sticker' ? p.kind : 'carrier',
      carton_no: p.carton_no ?? null, carton_total: p.carton_total ?? null,
    })),
  }
}
type LoadProgress = { lines: number, lines_complete: number, lines_unknown: number, expected: number, in_erbil: number, missing: number }
function validScanProgress(c: ReturnType<typeof cartonProgress>, l: LoadProgress) {
  if (!c || !l || !Array.isArray(c.not_scanned) || c.not_scanned.length > 60) return false
  const counts = [c.expected, c.registered, c.in_erbil, c.delivered, c.missing, c.unlabelled,
    l.lines, l.lines_complete, l.lines_unknown, l.expected, l.in_erbil, l.missing]
  return counts.every(n => Number.isSafeInteger(n) && n >= 0)
    && c.in_erbil > 0 && c.in_erbil <= c.registered && c.registered <= c.expected && c.delivered <= c.registered
    && c.missing === c.expected - c.in_erbil && c.unlabelled === Math.max(0, c.expected - c.registered)
    && c.complete === (c.expected > 0 && c.missing === 0)
    && c.not_scanned.length === Math.min(60, c.registered - c.in_erbil)
    && l.lines > 0 && l.lines_unknown < l.lines && l.lines_complete + l.lines_unknown <= l.lines && l.missing === l.expected - l.in_erbil
    && (c.complete ? l.lines_complete > 0 : l.lines_complete < l.lines)
    && (l.lines_complete + l.lines_unknown === l.lines) === (l.missing === 0)
    && l.expected >= c.expected && l.in_erbil >= c.in_erbil && l.missing >= c.missing
}

// Manifest searches are submitted in the body so tracking and customer
// identifiers never enter the URL. Only the authenticated Erbil team can read it.
async function receiptManifest(admin: any, staff: any, can: Caps, body: any) {
  if (!can.erbil) throw forbidden()
  const load = uuid(body.load_id, 'Load id')
  const item = body.item_id == null ? null : uuid(body.item_id, 'Item id')
  const tab = body.tab ?? 'missing', find = body.find ?? '', skip = body.skip ?? 0
  if (!['missing','received','issues','find'].includes(tab) || !Number.isSafeInteger(skip) || skip < 0 || skip > 10000000 ||
      typeof find !== 'string' || find.length > 100 || /[\x00-\x1f\x7f]/.test(find) || (tab === 'find') !== !!find.trim()) {
    throw bad('Invalid receipt search')
  }
  const {data, error} = await admin.rpc('gc_receipt_manifest_v1', {
    p_actor:staff.id, p_load:load, p_item:item, p_tab:tab, p_find:find.trim(), p_skip:skip
  })
  if (error) throw error
  if (data?.load_id !== load || data.item_id !== item || data.tab !== tab || data.skip !== skip ||
      (item && (data.focus?.item_id !== item || !/^[a-f0-9]{64}$/.test(data.focus.version))) ||
      !Array.isArray(data.rows) || data.rows.length > 25 || !data.units ||
      ![data.expected,data.registered,data.scanned,data.unlabelled,data.issues,data.unknown,data.total,
        data.units.carriers,data.units.stickers,data.units.cartons,data.units.inside].every(n => Number.isSafeInteger(n) && n >= 0)
      || data.scanned > data.registered || data.registered + data.unlabelled !== data.expected
      || data.units.carriers + data.units.stickers + data.units.cartons !== data.registered
      || data.rows.length !== Math.max(0,Math.min(25,data.total-skip))
      || data.rows.some((r:any) => !UUID.test(r?.item_id) || (item && r.item_id !== item) ||
        !/^[a-f0-9]{64}$/.test(r.version) || (tab === 'issues' ? !r.issue : !r.tracking))) {
    throw new Error('Incomplete receipt manifest')
  }
  return data
}

// Amortize the phone's round trip when scans pile up behind a slow response.
// Each label still has its own transaction, audit and customer notification.
// Stop at the first problem. A different load always needs a separate decision.
const RECEIPT_BATCH = 6
async function erbilBatch(req: Request, admin: any, staff: any, can: Caps, body: any) {
  if (!can.erbil) throw forbidden('Only Erbil warehouse staff can scan goods in')
  const { codes, scope, load_id } = body
  if (!Array.isArray(codes) || codes.length < 2 || codes.length > RECEIPT_BATCH ||
      codes.some(code => typeof code !== 'string' || !TRACKING.test(code)) ||
      new Set(codes).size !== codes.length) throw bad('Invalid receipt codes')
  const scoped = scope === 'line'
  if (!['all', 'load', 'line'].includes(scope) ||
      (scope === 'all' ? load_id !== null : typeof load_id !== 'string' || !UUID.test(load_id)) ||
      (scoped && (typeof body.item_id !== 'string' || !UUID.test(body.item_id) ||
        typeof body.version !== 'string' || !/^[0-9a-f]{64}$/.test(body.version))) ||
      Object.keys(body).some(key => !['codes', 'scope', 'load_id', ...(scoped ? ['item_id', 'version'] : [])].includes(key))) {
    throw bad('Invalid receipt selection')
  }
  const selection = scoped ? { load_id, item_id:body.item_id, version:body.version } : { load_id }
  const results = []
  const start = performance.now()
  for (const code of codes) {
    try {
      const receipt = await erbilScan(admin, staff, can, { ...selection, tracking:code }, scoped)
      results.push({ code, receipt })
    } catch (e) {
      // Use the single-scan public error mapping, including the exact carton
      // and load in a confirmation request. Never expose raw database errors.
      const response = failure(req, e)
      results.push({ code, status:response.status, error:await response.json() })
      break
    }
    // Return confirmed progress promptly even on a busy database. The client
    // keeps the untouched suffix in its durable queue, in the same order.
    if (performance.now() - start >= 2500) break
  }
  return results
}

// Scan a carton in at Erbil: "GC-244 · SHEIN · 4 of 5 cartons".
async function erbilScan(admin: any, staff: any, can: Caps, body: any, scoped = false) {
  if (!can.erbil) throw forbidden('Only Erbil warehouse staff can scan goods in')
  const tracking = cleanTracking(body.tracking)
  if (!tracking) throw bad('Tracking number is required')
  const expected = body.load_id == null ? null : uuid(body.load_id, 'Load id')
  const confirmed = body.confirmed_load_id == null ? null : uuid(body.confirmed_load_id, 'Confirmed load')
  const parcel = body.confirmed_parcel_id == null ? null : uuid(body.confirmed_parcel_id, 'Confirmed carton')
  if (!!confirmed !== !!parcel || (confirmed && (!expected || expected === confirmed))) throw bad('Invalid load confirmation')
  const target = scoped ? uuid(body.item_id,'Item id') : null
  if (scoped ? !expected || confirmed || typeof body.version !== 'string' || !/^[0-9a-f]{64}$/.test(body.version)
             : has(body,'version') || has(body,'item_id')) throw bad('Invalid receipt selection')
  // No unguarded fallback, even during a schema cache refresh. The database
  // locks, checks, records and calculates the receipt in one transaction.
  const { data, error } = scoped ? await admin.rpc('gc_scan_receipt_line_v1', {
    p_actor:staff.id,p_tracking:tracking,p_load:expected,p_item:target,p_version:body.version,
  }) : await admin.rpc('cargo_erbil_scan_v2', {
    p_tracking: tracking, p_actor: staff.id, p_expected_load: expected,
    p_confirmed_load: confirmed, p_confirmed_parcel: parcel,
  })
  if (error) throw error
  const scan = Array.isArray(data) ? data[0] : data
  if (scan?.outer_required && PACK_CODE.test(scan.outer_code)) {
    throw new Fail(409, 'Scan the outer carton label.', { code: 'outer_required', outer_code: scan.outer_code })
  }
  if (scan?.confirmation_required === true) {
    if (scoped || !expected || confirmed || scan.expected_load?.id !== expected || scan.tracking_number !== tracking ||
      !UUID.test(scan.parcel_id) || !UUID.test(scan.actual_load?.id) || scan.actual_load.id === expected) {
      throw new Error('Invalid receipt confirmation')
    }
    throw new Fail(409, 'This carton belongs to another load. Confirm before receiving.', {
      code: 'load_confirmation_required', tracking_number: tracking, parcel_id: scan.parcel_id,
      expected_load: { id: expected, load_code: scan.expected_load.load_code },
      actual_load: { id: scan.actual_load.id, load_code: scan.actual_load.load_code },
    })
  }
  const { item, load, cartons, load_cartons: loadProgress } = scan ?? {}
  if (!item?.id || (target && item.id !== target) || !load?.id || item.load_id !== load.id || scan.tracking_number !== tracking ||
      ((confirmed || expected) && load.id !== (confirmed || expected)) || (parcel && parcel !== scan.parcel_id) ||
      typeof scan.first_scan !== 'boolean' || !scan.erbil_scanned_at || !validScanProgress(cartons, loadProgress)) {
    throw new Error('Invalid scan progress')
  }
  const receipt = receiptState(loadProgress.expected, loadProgress.in_erbil, loadProgress.lines, loadProgress.lines_complete)
  let notification = null
  const packed = scan.kind === 'packed'
  if (packed && (!PACK_CODE.test(tracking) || !Number.isSafeInteger(scan.packed?.parcel_count) || scan.packed.parcel_count < 1)) {
    throw new Error('Invalid packed carton')
  }
  if (scan.first_scan && packed) {
    notification = await notifyCustomer(admin, item.directory_customer_id ?? null, `cargo:${scan.parcel_id}:packed`, 'cargo_erbil_cartons', 'کارتۆنەکەت گەیشتە هەولێر',
      `بار ${iso(load.load_code)} · 1 کارتۆن · ${iso(scan.packed.parcel_count)} پارسێل`)
  } else if (scan.first_scan && cartons.complete) {
    notification = await notifyCustomer(admin, item.directory_customer_id ?? null, `cargo:${item.id}:erbil-cartons`, 'cargo_erbil_cartons', 'کارتۆنەکانت گەیشتنە هەولێر',
      `بار ${iso(load.load_code)} · ${iso(item.item_type)} · ${iso(`${cartons.in_erbil}/${cartons.expected}`)} کارتۆن`)
  }
  if (scan.first_scan) await audit(admin, staff, 'erbil_scanned', item.id, { tracking, load_id: load.id, in_erbil: cartons.in_erbil, expected: cartons.expected,
    ...(packed ? { packed_carton_id: scan.parcel_id, parcel_count: scan.packed.parcel_count } : {}),
    ...(target ? { selected_line: target } : {}),
    ...(confirmed ? { selected_load_id: expected, confirmed_load_id: confirmed, parcel_id: parcel } : {}) })
  return {
    tracking_review: true,
    scan: { tracking_number: scan.tracking_number, kind: packed ? 'packed' : scan.kind === 'sticker' ? 'sticker' : 'carrier',
      ...(packed ? { parcel_count: scan.packed.parcel_count } : {}), carton_no: scan.carton_no ?? null,
      carton_total: scan.carton_total ?? null, first_scan: Boolean(scan.first_scan), scanned_at: scan.erbil_scanned_at ?? null, load_arrived: scan.first_scan && receipt === 'complete', transport_arrived: Boolean(scan.transport_arrived) },
    item: itemOut(withPacking(item,cartons), can), load: { ...loadOut(load, can), receipt_status: receipt }, cartons,
    load_cartons: { ...loadProgress, receipt_status: receipt },
    other_load: Boolean(confirmed), confirmed_other_load: Boolean(confirmed),
    weigh_needed: !item.erbil_arrived_at || (unitOf(item.billing_unit ? item : load) === 'cbm' ? item.cbm : item.weight_kg) == null,
    notification,
  }
}

// ---------- delivery with proof ----------
const keyOf = (row: any) => row?.directory_customer_id ? String(row.directory_customer_id) : String(row?.customer_label ?? '').trim().toUpperCase()
async function openLinesOf(admin: any, key: string) {
  const { data, error } = await admin.from('gc_erbil_receipt_lines').select('*').eq('customer_key', key).is('delivered_at', null).order('created_at').limit(300)
  if (error) throw error
  return data ?? []
}
async function loadsById(admin: any, ids: string[]) {
  const m = new Map<string, any>()
  for (const part of chunks([...new Set(ids)], 80)) {
    const data = await reportRows(() => admin.from('cargo_loads').select('*', { count: 'exact' }).in('id', part))
    for (const l of data) m.set(String(l.id), l)
  }
  return m
}
async function directoryCustomer(admin: any, id: string | null) {
  if (!id) return null
  const r = await admin.from('customer_directory').select('id,gc_code,name,whatsapp_phone,phone,auth_user_id').eq('id', id).maybeSingle()
  if (r.error) throw r.error
  return r.data ? { id: r.data.id, gc_code: r.data.gc_code ?? null, name: r.data.name ?? null, whatsapp_phone: r.data.whatsapp_phone || r.data.phone || null, has_account: Boolean(r.data.auth_user_id) } : null
}
function lineWithLoad(row: any, load: any, can: Caps) {
  return { ...itemOut(row, can), load_code: load?.load_code ?? null, load_status: load?.status ?? null, origin: originOf(load), mode: modeOf(load),
    opened_at: load?.opened_at ?? null, cartons_expected: row.expected, cartons_registered: row.registered,
    cartons_in_erbil: row.scanned, cartons_delivered: row.delivered }
}

// No address or phone on a generic barcode search. Large customers are
// chunked so the PostgREST query stays within URL limits.
async function erbilInstructions(admin: any, ids: string[]) {
  const result = new Map<string, any>()
  const chunks = Array.from({length: Math.ceil(ids.length / 80)}, (_,i) => ids.slice(i*80,i*80+80))
  await Promise.all(chunks.map(async group => {
    const {data,error} = await admin.from('gc_erbil_release_v1')
      .select('item_id,request_id,mode,city,ready,assigned').in('item_id',group)
    if (error) throw error
    for (const row of data || []) result.set(row.item_id,row)
  }))
  return result
}

// Scan any carton of the customer (or type the GC code): everything of theirs
// that is in Erbil and not yet handed over, and what is still on the way.
async function deliveryLookup(admin: any, can: Caps, url: URL) {
  if (!can.deliver && !can.rates) throw forbidden()
  const tracking = cleanTracking(url.searchParams.get('tracking'))
  let key: string, scanned = null, label: string | null = null
  if (tracking) {
    const { data, error } = await admin.from('gc_cargo_packing_rows').select(PARCEL_COLUMNS).eq('tracking_number', tracking).limit(1)
    if (error) throw error
    const p = (data ?? [])[0] ?? await outerLabel(admin, tracking)
    if (!p) throw new Fail(404, 'This code is not registered on any load.', { code: 'parcel_not_found' })
    const it = await getItem(admin, p.item_id)
    key = keyOf(it); label = it.customer_label ?? null
    scanned = { tracking_number: p.tracking_number, item_id: p.item_id, kind: p.kind === 'packed' || p.kind === 'sticker' ? p.kind : 'carrier',
      ...(p.kind === 'packed' ? { parcel_count: p.parcel_count, item_ids: p.item_ids } : {}), carton_no: p.carton_no ?? null, carton_total: p.carton_total ?? null, delivered_at: p.delivered_at ?? null }
  } else if (text(url.searchParams.get('key'))) {
    // From a line on screen: the customer's key (directory id, or a walk-in sender's name).
    const raw = text(url.searchParams.get('key')).normalize('NFKC')
    if (raw.length > 160) throw bad('GC customer code is required')
    key = UUID.test(raw) ? raw.toLowerCase() : raw.trim().toUpperCase()
  } else {
    const gc = cleanGc(url.searchParams.get('code'))
    if (!gc) throw bad('Scan a carton or enter the GC customer code')
    const c = await findCustomer(admin, gc)
    if (!c) throw new Fail(404, `Customer ${gc} was not found`)
    key = String(c.id); label = c.name ?? null
  }
  const rows = await openLinesOf(admin, key)
  const [loads,guarded,orders,stages] = await Promise.all([
    loadsById(admin, rows.map((r: any) => String(r.load_id))),
    UUID.test(key) && rows.length ? admin.from('gc_receipt_codes').select('item_id').eq('customer_id',key)
      .is('cancelled_at',null).is('verified_at',null).in('item_id',rows.map((r:any)=>r.id)) : {data:[]},
    erbilInstructions(admin,rows.map((r:any)=>r.id)), lineStages(admin,rows),
  ])
  if (guarded.error) throw guarded.error
  const protectedIds = new Set((guarded.data??[]).map((g:any)=>g.item_id))
  // Reuse the same physical counts as Erbil without loading every parcel on every open line.
  const shaped = rows.filter((r: any) => loads.get(String(r.load_id))?.status !== 'closed')
    .map((r: any) => {
      const order = orders.get(r.id)
      const allowed = !order || (can.erbil && order.mode!=='hold' && order.ready===true && order.assigned===false)
      const choice = order && (can.erbil
        ? { mode:order.mode, request:order.request_id, city:order.city, assigned:order.assigned, ready:order.ready }
        : { mode:'restricted' })
      const stage = stages.get(r.id)
      return { ready:Boolean(allowed && canHandOver(stage) && r.erbil_arrived_at && !r.pending_packed),
        out:{...lineWithLoad(r, loads.get(String(r.load_id)), can),receipt_required:protectedIds.has(r.id),
          ...(r.erbil_arrived_at ? { handover_stage:stage ?? 'unknown' } : {}),
          ...(choice ? {erbil_choice:choice} : {})} }
    })
  const first = rows[0]
  return {
    customer: (await directoryCustomer(admin, UUID.test(key) ? key : null)) ?? { id: null, gc_code: first?.gc_code ?? null, name: first?.customer_label ?? label },
    customer_key: key, scanned,
    ready: shaped.filter((x: any) => x.ready).map((x: any) => x.out),
    waiting: shaped.filter((x: any) => !x.ready).map((x: any) => x.out),
  }
}

export function deliveryText(lines: any[], loads: Map<string, any>, receiver: string | null) {
  const first = lines[0] ?? {}
  const who = [first.gc_code, first.customer_label && first.customer_label !== first.gc_code ? first.customer_label : null].filter(Boolean).join(' · ')
  return [`Globall Cloud | ${who}`, '🚚 کاڵاکانت گەیەندران',
    ...lines.map((i) => `• بار ${iso(loads.get(String(i.load_id))?.load_code ?? '')} · ${iso(i.item_type)} · ${lineQuantity(i)}`),
    receiver ? `وەرگر: ${receiver}` : null,
    first.delivery_driver ? `شۆفێر: ${first.delivery_driver}` : null].filter(Boolean).join('\n')
}

// Hand goods to the customer: one customer's lines, with a photo of the hand-over.
async function deliver(admin: any, staff: any, can: Caps, form: FormData) {
  if (!can.deliver && !can.rates) throw forbidden('Only Erbil, delivery and driver staff can hand goods over')
  const raw = form.getAll('item_ids').flatMap((v) => String(v).split(',')).map((v) => v.trim()).filter(Boolean)
  const ids = [...new Set(raw.map((v) => uuid(v, 'Line')))]
  if (!ids.length || ids.length > 200) throw bad('Choose 1 to 200 lines')
  const pin = String(form.get('receipt_code') ?? '').trim()
  if (pin && (!/^[0-9]{8}$/.test(pin) || ids.length !== 1)) throw new Fail(400,'Use one line with its 8-digit receipt code.',{ code:'receipt_one' })
  const receiver = shortText(form.get('receiver'), 'Receiver', 120)
  const fieldDriver = ['driver', 'delivery'].includes(String(staff.role)) ? (text(staff.full_name).slice(0, 80) || null) : null
  const driver = shortText(form.get('delivery_driver'), 'Driver', 80) ?? fieldDriver
  // Checked before the photos go up; the database checks again under lock.
  const { data: rows, error } = await admin.from('gc_erbil_receipt_lines').select(HANDOVER_FIELDS + ',directory_customer_id,customer_label').in('id', ids)
  if (error) throw error
  if ((rows ?? []).length !== ids.length) throw new Fail(404, 'Line not found')
  const shape = handoverLines(rows)
  if (new Set((rows ?? []).map(keyOf)).size > 1) throw new Fail(400, 'Deliver one customer at a time', { code: 'mixed_customers' })
  if ((rows ?? []).some((r: any) => !r.erbil_arrived_at)) throw new Fail(409, 'Goods must arrive in Erbil before delivery', { code: 'not_arrived' })
  if ((rows ?? []).some((r: any) => r.delivered_at)) throw new Fail(409, 'These goods were already delivered.', { code: 'already_delivered' })
  let requests: Record<string,string> | null = null
  if (form.has('instructions')) {
    if (!can.erbil) throw forbidden()
    const raw = String(form.get('instructions'))
    if (raw.length > 18000) throw bad('Invalid instructions')
    let selected
    try { selected = JSON.parse(raw) } catch { throw bad('Invalid instructions') }
    if (!selected || typeof selected !== 'object' || Array.isArray(selected) ||
      Object.keys(selected).length!==ids.length || ids.some(id=>typeof selected[id]!=='string'||!UUID.test(selected[id])))
      throw bad('Invalid instructions')
    const orders = await erbilInstructions(admin,ids)
    const first = orders.get(ids[0])
    if (ids.some(id=>orders.get(id)?.mode==='hold')) throw new Fail(409,'On hold in Erbil.',{code:'on_hold'})
    if (!first || !['forward','pickup'].includes(first.mode) || ids.some(id=>{
      const order=orders.get(id)
      return !order || order.request_id!==first.request_id || order.request_id!==selected[id] ||
        order.ready!==true || order.assigned!==false
    })) throw new Fail(409,'Refresh the Erbil request.',{code:'choice_changed'})
    if (first.mode==='pickup' && driver) throw new Fail(409,'Office pickup only.',{code:'pickup_only'})
    if (!receiver || receiver.length<2 || (first.mode==='forward' && (!driver || driver.length<2)))
      throw new Fail(400,'Check the recipient and carrier.',{code:'choice_details'})
    requests = selected
  }
  await checkHandOver(admin,rows)
  const up = await uploadPhotos(admin, form, `cargo/delivery/${new Date().toISOString().slice(0, 10)}`, true)
  const proof = {p_actor:staff.id,p_driver:driver,p_receiver:receiver,p_photos:up.photos}
  const r = requests
    ? await admin.rpc('gc_erbil_handover_v1',{...proof,p_item_ids:ids,p_pin:pin||null,p_requests:requests})
    : pin
    ? await admin.rpc('gc_receipt_deliver_v1',{...proof,p_pin:pin,p_item:ids[0],
        p_trip:null,p_key:null,p_stop:null,p_revision:null,p_fields:null})
    : await admin.rpc('cargo_deliver_v1', { p_item_ids: ids, ...proof })
  if (r.error || (pin && r.data?.mismatch)) {
    await admin.storage.from(BUCKET).remove(up.paths)
    if (r.error) throw r.error
    throw new Fail(409,'Invalid or expired receipt code.',{code:'receipt_mismatch'})
  }
  const delivered = (pin || requests) ? r.data?.items : r.data
  if ((pin || requests) && (!Array.isArray(delivered) || delivered.length!==ids.length || ids.some(id=>!delivered.some((line:any)=>line.id===id)))) throw new Fail(503,'Check the recorded handover.')
  const updated: any[] = (Array.isArray(delivered) ? delivered : (delivered ? [delivered] : [])).map(shape)
  const loads = await loadsById(admin, updated.map((i) => String(i.load_id)))
  for (const item of updated) {
    await notifyCustomer(admin, item.directory_customer_id ?? null, `cargo:${item.id}:delivered`, 'cargo_delivered', 'کاڵاکانت گەیەندران',
      [`بار ${iso(loads.get(String(item.load_id))?.load_code ?? '')}`, iso(item.item_type), lineQuantity(item), receiver ? `وەرگر: ${receiver}` : null].filter(Boolean).join(' · '))
  }
  await audit(admin, staff, 'delivered_with_photo', ids[0], { count: updated.length, item_ids: ids, receiver, driver, photos: up.paths.length })
  return { delivered: updated.length, items: updated.map((i) => itemOut(i, can)), whatsapp_text: deliveryText(updated, loads, receiver) }
}

// ---------- customer accounts: payments and debts ----------
const PAY_METHODS = new Set(['cash', 'transfer', 'card', 'other'])
const money2 = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? round2(n) : 0 }
// A customer is their directory record (GC code) or, for a walk-in sender
// without one, the upper-cased name their lines were received under.
async function resolveAccount(admin: any, src: { code?: unknown, key?: unknown, directory_customer_id?: unknown, gc_code?: unknown, customer_key?: unknown }) {
  const rawKey = text(src.key ?? src.customer_key)
  const dir = text(src.directory_customer_id) || (UUID.test(rawKey) ? rawKey : '')
  if (UUID.test(dir)) {
    const c = await directoryCustomer(admin, dir.toLowerCase())
    if (!c) throw new Fail(404, 'Customer not found')
    return { key: String(c.id), customer: c }
  }
  const gc = cleanGc(src.code ?? src.gc_code)
  if (gc) {
    const c = await findCustomer(admin, gc)
    if (!c) throw new Fail(404, `Customer ${gc} was not found`)
    return { key: String(c.id), customer: await directoryCustomer(admin, String(c.id)) }
  }
  const label = rawKey.normalize('NFKC').trim().toUpperCase()
  if (!label || label.length > 160) throw bad('GC customer code is required')
  return { key: label, customer: null }
}
async function staffNames(admin: any, ids: string[]) {
  const m = new Map<string, string>()
  const want = [...new Set(ids.filter(Boolean))]
  for (const part of chunks(want, 80)) {
    const data = await reportRows(() => admin.from('staff').select('id,full_name', { count: 'exact' }).in('id', part))
    for (const s of data) m.set(String(s.id), s.full_name ?? '')
  }
  return m
}
function paymentOut(p: any, loads: Map<string, any>, names: Map<string, string>) {
  return {
    id: p.id, currency: p.currency, amount: money2(p.amount), fx_iqd_per_usd: p.fx_iqd_per_usd === null || p.fx_iqd_per_usd === undefined ? null : Number(p.fx_iqd_per_usd),
    amount_usd: money2(p.amount_usd), method: p.method, note: p.note ?? null, received_on: p.received_on, created_at: p.created_at ?? null,
    created_by: names.get(String(p.created_by)) ?? null, load_id: p.load_id ?? null, load_code: p.load_id ? (loads.get(String(p.load_id))?.load_code ?? null) : null,
    in_cash_book: Boolean(p.cash_source_ref), voided_at: p.voided_at ?? null, void_reason: p.void_reason ?? null,
    voided_by: p.voided_by ? (names.get(String(p.voided_by)) ?? null) : null,
  }
}
export function balanceOut(row: any, lines: any[], payments: any[]) {
  if (row) return { lines: Number(row.lines || 0), unpriced_lines: Number(row.unpriced_lines || 0), billed_usd: money2(row.billed_usd),
    paid_usd: money2(row.paid_usd), payments: Number(row.payments || 0), due_usd: money2(row.due_usd), last_payment_on: row.last_payment_on ?? null }
  // Fallback when the balance view has no row yet: same rule as the view.
  const live = payments.filter((p) => !p.voided_at)
  const billed = round2(lines.reduce((s, i) => s + Number(i.amount_usd || 0), 0))
  const paid = round2(live.reduce((s, p) => s + Number(p.amount_usd || 0), 0))
  const marked = round2(lines.filter((i) => i.payment_status === 'paid').reduce((s, i) => s + Number(i.amount_usd || 0), 0))
  return { lines: lines.length, unpriced_lines: lines.filter((i) => i.rate_usd_per_kg === null || i.rate_usd_per_kg === undefined).length, billed_usd: billed,
    paid_usd: paid, payments: live.length, due_usd: live.length ? round2(billed - paid) : round2(billed - marked), last_payment_on: live[0]?.received_on ?? null }
}
// A REST row limit applies even if .limit() asks for more. Use a fresh,
// deterministically ordered query for each slice. Don't publish a partial
// total if a page is missing or the set changes size during collection.
async function reportRows(query: () => any, key = 'id'): Promise<any[]> {
  const rows: any[] = []
  const seen = new Set<string>()
  let total: number | undefined
  const incomplete = () => new Fail(503, 'The report changed. Refresh and try again.', { code: 'report_incomplete' })
  for (;;) {
    const { data, count, error } = await query().order(key).range(rows.length, rows.length + 999)
    if (error) throw error
    if (!Array.isArray(data) || !Number.isSafeInteger(count) || count < 0 ||
        (total !== undefined && total !== count)) throw incomplete()
    total = count
    for (const row of data) {
      const id = row[key]
      if (id == null || seen.has(id)) throw incomplete()
      seen.add(id)
      rows.push(row)
    }
    if (rows.length === count) return rows
    if (!data.length || rows.length > count) throw incomplete()
  }
}
async function accountData(admin: any, can: Caps, acc: { key: string, customer: any }) {
  const [lines, payments, ba, current] = await Promise.all([
    /* The conversion below is for a new receipt. Existing line rates stay with their loads. */
    reportRows(() => admin.from('gc_erbil_receipt_lines').select('*', { count: 'exact' }).eq('customer_key', acc.key).order('created_at')),
    reportRows(() => admin.from('cargo_payments').select('*', { count: 'exact' }).eq('customer_key', acc.key)
      .order('received_on', { ascending: false }).order('created_at', { ascending: false })),
    admin.from('cargo_customer_balances').select('*').eq('customer_key', acc.key).maybeSingle(),
    conversionForDisplay(admin),
  ])
  if (ba.error) throw ba.error
  if (!lines.length && !payments.length) throw new Fail(404, 'This customer has no cargo yet', { code: 'no_cargo' })
  const loads = await loadsById(admin, [...lines.map((i) => String(i.load_id)), ...payments.map((p) => String(p.load_id || '')).filter(Boolean)])
  const names = await staffNames(admin, payments.flatMap((p) => [p.created_by, p.voided_by]).filter(Boolean))
  const latest = [...loads.values()].sort((a, b) => String(b.opened_at).localeCompare(String(a.opened_at)))[0]
  const last = lines[lines.length - 1]
  return {
    customer: { key: acc.key, id: acc.customer?.id ?? null, gc_code: acc.customer?.gc_code ?? last?.gc_code ?? null,
      name: acc.customer?.name ?? last?.customer_label ?? acc.key, whatsapp_phone: acc.customer?.whatsapp_phone ?? null, has_account: Boolean(acc.customer?.has_account) },
    balance: balanceOut(ba.data, lines, payments),
    lines: lines.map((i) => ({ ...lineWithLoad(i, loads.get(String(i.load_id)), can), fx_iqd_per_usd: Number(loads.get(String(i.load_id))?.fx_iqd_per_usd ?? 1680) })),
    payments: payments.map((p) => paymentOut(p, loads, names)),
    fx_iqd_per_usd: Number(latest?.fx_iqd_per_usd ?? 1680), market_fx: current,
  }
}
async function accountView(admin: any, can: Caps, url: URL) {
  if (!can.money) throw forbidden('Only finance staff can see customer accounts')
  return accountData(admin, can, await resolveAccount(admin, { code: url.searchParams.get('code'), key: url.searchParams.get('key') }))
}

async function recordPayment(admin: any, staff: any, can: Caps, body: any) {
  if (!can.money) throw forbidden('Only finance staff can record payments')
  const request = has(body, 'request_id') ? uuid(body.request_id, 'Payment request') : null
  const acc = await resolveAccount(admin, body)
  const latest = await admin.from('cargo_load_items').select('id,gc_code,customer_label').eq('customer_key', acc.key).order('created_at', { ascending: false }).limit(1)
  if (latest.error) throw latest.error
  const line = (latest.data ?? [])[0]
  if (!line) throw new Fail(404, 'This customer has no cargo yet', { code: 'no_cargo' })
  const currency = (text(body.currency) || 'USD').toUpperCase()
  if (currency !== 'USD' && currency !== 'IQD') throw bad('Currency must be USD or IQD')
  const amount = decimal(body.amount, 'Amount', 999999999)
  if (!amount || amount <= 0) throw bad('Enter the amount')
  const fx = currency === 'IQD' ? rateInput(body.fx_iqd_per_usd) : null
  if (currency === 'IQD' && !validRate(fx)) throw bad('Exchange rate is required for IQD')
  const method = text(body.method) || 'cash'
  if (!PAY_METHODS.has(method)) throw bad('Payment method must be cash, transfer, card or other')
  const note = shortText(body.note, 'Note', 500)
  const receivedOn = isoDate(body.received_on)
  const loadId = text(body.load_id) ? uuid(body.load_id, 'Load id') : null
  if (loadId) await getLoad(admin, loadId)
  let gc: string | null = null
  try { gc = cleanGc(acc.customer?.gc_code ?? line.gc_code) } catch { gc = null }
  const label = shortText(acc.customer?.name || line.customer_label || acc.key, 'Customer name', 120) || acc.key.slice(0, 120)
  const args = {
    p_customer_key: acc.key, p_directory_customer_id: acc.customer?.id ?? null, p_gc_code: gc, p_customer_label: label, p_load_id: loadId,
    p_currency: currency, p_amount: amount, p_fx: fx, p_method: method, p_note: note, p_received_on: receivedOn, p_actor: staff.id,
  }
  // Allow older open forms to finish. Never retry a keyed payment without its key.
  const quoteId = has(body, 'market_rate_id') ? uuid(body.market_rate_id, 'Rate id') : null
  if (quoteId && (!request || currency !== 'IQD' || !validRate(fx))) throw bad('Invalid exchange rate')
  const { data, error } = quoteId
    ? await admin.rpc('gc_record_market_payment', { ...args, p_request_id: request, p_rate_id: quoteId })
    : request ? await admin.rpc('cargo_record_payment_v2', { ...args, p_request_id: request })
    : await admin.rpc('cargo_record_payment_v1', args)
  if (error) throw error
  const payment = Array.isArray(data) ? data[0] : data
  if (!payment?.id || (request && (payment.request_id !== request || typeof payment.replayed !== 'boolean'))) {
    throw new Error('Missing payment confirmation')
  }
  const replayed = payment.replayed === true
  if (!replayed) {
    await audit(admin, staff, 'payment_recorded', payment.id, { customer_key: acc.key, currency, amount, amount_usd: payment.amount_usd, method, cash_book: Boolean(payment.cash_source_ref) })
    const shown = currency === 'IQD' ? `${fmt(amount)} IQD` : `${fmt(amount)}$`
    await notifyCustomer(admin, acc.customer?.id ?? null, `cargo-pay:${payment.id}`, 'cargo_payment', 'پارەکەت وەرگیرا', `${iso(shown)} · ${iso(receivedOn)}`)
  }
  return { payment: { id: payment.id, amount_usd: money2(payment.amount_usd), in_cash_book: Boolean(payment.cash_source_ref), replayed }, account: await accountData(admin, can, acc) }
}

async function voidPayment(admin: any, staff: any, can: Caps, body: any) {
  if (!can.rates) throw forbidden('Only managers and accountants can void a payment')
  const id = uuid(body.id, 'Payment')
  const reason = shortText(body.reason, 'Reason', 300)
  if (!reason || reason.length < 3) throw bad('Write why the payment is voided')
  const { data, error } = await admin.rpc('cargo_void_payment_v1', { p_payment_id: id, p_actor: staff.id, p_reason: reason })
  if (error) throw error
  const payment = Array.isArray(data) ? data[0] : data
  if (!payment?.id) throw new Error('cargo_void_payment_v1 returned no row')
  await audit(admin, staff, 'payment_voided', id, { customer_key: payment.customer_key, amount_usd: payment.amount_usd, reason })
  return { voided: id, account: await accountData(admin, can, { key: String(payment.customer_key), customer: await directoryCustomer(admin, payment.directory_customer_id ?? null) }) }
}

// Only return shipment references already present in the load reader. A
// name, phone or printed GC string is never proof of account ownership.
// The staff console intersects this index with its own permitted directory.
async function customerActivity(admin: any, can: Caps) {
  if (!can.money && !can.origins.length && !can.erbil) throw forbidden()
  const changed = () => new Fail(503, 'Shipment activity changed. Refresh and try again.')
  const [loads, lines] = await Promise.all([
    reportRows(() => admin.from('cargo_loads')
      .select('id,load_code,origin,mode,status,opened_at,shipped_at', { count: 'exact' })
      .order('opened_at', { ascending: false })),
    reportRows(() => admin.from('cargo_load_items')
      .select('id,load_id,directory_customer_id,customer_key,gc_code', { count: 'exact' })),
  ])
  const byId = new Map(loads.map((load, rank) => [load.id, { load, rank }]))
  const groups = new Map<string, { ids:Set<string>, lines:number, code:string|null }>()
  for (const line of lines) {
    const id = line.directory_customer_id
    if (id == null) continue
    const load = byId.get(line.load_id)?.load
    if (!load || !UUID.test(id) || id !== line.customer_key || !has(STATUS_FLOW, load.status)) throw changed()
    if (!can.money && !atOrigin(can,load) && !(can.erbil && ['arrived','closed'].includes(load.status))) continue
    // A scoped warehouse can have cargo but no legacy contacts. Include
    // only a consistent code already printed on its visible goods. No
    // lookup of the name, login status, phone or email in the directory.
    const code = !can.money && /^GC-[A-Z0-9-]{2,30}$/.test(line.gc_code) ? line.gc_code : null
    const group = groups.get(id) ?? { ids:new Set<string>(), lines:0, code }
    if (group.code !== code) group.code = null
    group.ids.add(load.id)
    group.lines++
    groups.set(id,group)
  }
  const recent = new Set<string>()
  const activity = Array.from(groups, ([id, group]) => {
    const ids = [...group.ids].sort((a,b) => byId.get(a)!.rank - byId.get(b)!.rank).slice(0,12)
    for (const key of ids) recent.add(key)
    return { directory_customer_id:id, count:group.ids.size, recent:ids, ...(group.code ? { gc_code:group.code } : {}) }
  })
  const result = { activity, loads:loads.filter(row => recent.has(row.id)).map(row => ({
    id:row.id, load_code:row.load_code, origin:originOf(row), mode:modeOf(row), status:row.status,
    shipped_at:row.shipped_at ?? null,
  })) }
  if (!can.money) return result
  // A receipt outage must not make the shipment list disappear, nor should
  // a changing balance be silently replaced by zero.
  try {
    const rows = await reportRows(() => admin.from('cargo_customer_balances')
      .select('customer_key,directory_customer_id,lines,due_usd,unpriced_lines', { count:'exact' }), 'customer_key')
    const advances = await receiptCredits(admin,rows)
    const balances = []
    const left = new Set(groups.keys())
    for (const row of rows.concat(advances)) {
      const id = row.directory_customer_id
      if (id == null) continue
      const lines = Number(row.lines), unpriced = Number(row.unpriced_lines)
      const cents = Math.round(Number(row.due_usd)*100)
      if (!UUID.test(id) || row.customer_key !== id ||
          [row.lines,row.unpriced_lines,row.due_usd].some(v => v == null || !String(v).trim()) ||
          !Number.isSafeInteger(lines) || lines !== (groups.get(id)?.lines ?? 0) ||
          !Number.isSafeInteger(unpriced) || unpriced < 0 || unpriced > lines || !Number.isSafeInteger(cents)) throw changed()
      left.delete(id)
      balances.push({ directory_customer_id:id, due_usd:cents/100, unpriced_lines:unpriced })
    }
    if (left.size) throw changed()
    return { ...result, balances }
  } catch (_) {
    return { ...result, balances:null }
  }
}

// One customer balance includes payments without a load reference. Never
// infer debt by summing line statuses or net one customer's credit against another.
async function accountSummary(admin: any, can: Caps) {
  if (!can.money) throw forbidden('Only finance staff can see customer accounts')
  // Compute unallocated advances and balances in the same database snapshot.
  // The wire shape contains no names, keys, telephone numbers or history.
  const totals = await admin.from('gc_cargo_account_totals_v1')
    .select('billed_usd,paid_usd,due_usd,credit_usd,debtors,unpriced_lines,complete').limit(2)
  if (totals.error && !['42P01','PGRST205'].includes(totals.error.code)) throw new Fail(503,'Missing balance totals')
  if (!totals.error && totals.data?.length) {
    const row = totals.data[0]
    const money = ['billed_usd','paid_usd','due_usd','credit_usd']
    const counts = ['debtors','unpriced_lines']
    if (totals.data.length !== 1 || row?.complete !== true ||
        money.some(k=>!Number.isFinite(row[k]) || row[k]<0 || !Number.isSafeInteger(Math.round(row[k]*100))) ||
        counts.some(k=>!Number.isSafeInteger(row[k]) || row[k]<0)) throw new Fail(503,'Missing balance totals')
    return Object.fromEntries([...money,...counts].map(k=>[k,row[k]]))
  }
  // During migration or rollback a missing aggregate is never interpreted as
  // a zero. Rebuild from the original, independently validated paged sources.
  const rows = await reportRows(() => admin.from('cargo_customer_balances')
    .select('customer_key,billed_usd,paid_usd,due_usd,unpriced_lines', { count: 'exact' }), 'customer_key')
  const advances = await receiptCredits(admin,rows).catch(() => { throw new Fail(503,'Missing receipt totals') })
  let billed = 0, paid = 0, due = 0, credit = 0, debtors = 0, unpriced = 0
  for (const row of rows.concat(advances)) {
    const fields = [row.billed_usd, row.paid_usd, row.due_usd, row.unpriced_lines]
    if (fields.some(v => v == null || String(v).trim() === '' || !Number.isFinite(Number(v))) ||
        !Number.isSafeInteger(Number(row.unpriced_lines)) || Number(row.unpriced_lines) < 0) {
      throw new Fail(503, 'Missing balance totals')
    }
    billed += Math.round(Number(row.billed_usd) * 100)
    paid += Math.round(Number(row.paid_usd) * 100)
    const cents = Math.round(Number(row.due_usd) * 100)
    if (cents > 0) { debtors++; due += cents }
    else credit -= cents
    unpriced += Number(row.unpriced_lines)
  }
  return { billed_usd: billed / 100, paid_usd: paid / 100, due_usd: due / 100, credit_usd: credit / 100, debtors, unpriced_lines: unpriced }
}

async function debtsView(admin: any, can: Caps) {
  if (!can.money) throw forbidden('Only finance staff can see customer debts')
  // Page by stable customer key, not by a balance that can move while a
  // cashier is receiving money. Rank only after the full list has arrived.
  const data = await reportRows(() => admin.from('cargo_customer_balances').select('*', { count: 'exact' })
    .gt('due_usd', 0), 'customer_key')
  const rows = data.filter(r => Number(r.due_usd) > 0).sort((a, b) => Number(b.due_usd) - Number(a.due_usd))
  return {
    debtors: rows.map((r: any) => ({ key: r.customer_key, gc_code: r.gc_code ?? null, name: r.customer_label ?? null, lines: Number(r.lines || 0), billed_usd: money2(r.billed_usd),
      paid_usd: money2(r.paid_usd), due_usd: money2(r.due_usd), payments: Number(r.payments || 0), last_payment_on: r.last_payment_on ?? null, oldest_unpaid_at: r.oldest_unpaid_at ?? null })),
    total_due_usd: round2(rows.reduce((s: number, r: any) => s + Number(r.due_usd || 0), 0)),
  }
}

// ---------- dashboard ----------
// Dates are counted in Erbil time (UTC+3), where the warehouses work.
const erbilDay = (d = new Date()) => new Date(d.getTime() + 3 * 3600_000).toISOString().slice(0, 10)
async function dashboard(admin: any, can: Caps) {
  if (!can.manage && !can.erbil && !can.deliver && !can.money) throw forbidden()
  const today = erbilDay()
  const days = Array.from({ length: 7 }, (_, n) => erbilDay(new Date(Date.now() - n * 86400_000)))
  // A past receipt remains part of its original day after arrival or close.
  // Carrier labels describe parcels. A sealed carton has one row, even if
  // it holds different goods or waybills received on more than one day.
  const [open, recent, labels, sealed] = await Promise.all([
    reportRows(() => admin.from('cargo_loads').select('*', { count: 'exact' })
      .neq('status', 'closed').order('opened_at', { ascending: false })),
    reportRows(() => admin.from('cargo_load_items').select('id,load_id,dubai_received_dates,customer_key', { count: 'exact' })
      .neq('registered_in_erbil', true).overlaps('dubai_received_dates', days)),
    reportRows(() => admin.from('cargo_parcels')
      .select('id,load_id,kind,received_on,created_at,erbil_scanned_at,cargo_load_items!inner(registered_in_erbil)', { count: 'exact' })
      .gte('received_on', days[6])),
    reportRows(() => admin.from('cargo_packed_cartons').select('id,sealed_at', { count: 'exact' })
      .is('reopened_at', null).gte('sealed_at', days[6] + 'T00:00:00+03:00')),
  ])
  const totals = await totalsByLoad(admin, open)
  const out = (l: any) => loadOut(l, can, totals.get(String(l.id)))
  const entered = new Set(open.filter(l => l.registered_in_erbil).map(l => l.id))
  const counts = new Map(days.map(day => [day, { parcels: 0, cartons: 0 }]))
  for (const p of labels) {
    if (entered.has(p.load_id) || p.cargo_load_items?.registered_in_erbil ||
        (p.erbil_scanned_at && Date.parse(p.erbil_scanned_at) <= Date.parse(p.created_at))) continue
    const day = counts.get(p.received_on)
    if (!day) continue
    if (p.kind === 'carrier') day.parcels++
    if (p.kind === 'sticker') day.cartons++
  }
  for (const carton of sealed) {
    const day = counts.get(erbilDay(new Date(carton.sealed_at)))
    if (day) day.cartons++
  }
  const received = days.map((d) => {
    const lines = recent.filter(i => !entered.has(i.load_id) && i.dubai_received_dates.includes(d))
    return { date: d, lines: lines.length, customers: new Set(lines.map(i => i.customer_key)).size, ...counts.get(d)! }
  })
  const daysSince = (v: unknown) => v ? Math.max(0, Math.floor((Date.now() - Date.parse(String(v))) / 86400_000)) : null
  const inTransit = open.filter((l) => l.status === 'shipped').map((l) => ({ ...out(l), days_on_way: daysSince(l.shipped_at) }))
  const arrived = open.filter((l) => l.status === 'arrived').map((l) => {
    const o: any = out(l)
    return { ...o, awaiting_weigh: Math.max(0, o.lines - o.arrived_lines), awaiting_delivery: o.ready_lines }
  })
  const handover = Object.fromEntries(workFields.map(key => [key, arrived.some(l => l[key] == null)
    ? null : arrived.reduce((n,l) => n + l[key],0)]))
  const result: Record<string, unknown> = {
    today, received,
    receiving: open.filter((l) => l.status === 'receiving').map(out),
    in_transit: inTransit, arrived,
    totals: {
      receiving_loads: open.filter((l) => l.status === 'receiving').length,
      in_transit_loads: inTransit.length, in_transit_boxes: inTransit.reduce((s, l: any) => s + Number(l.boxes || 0), 0),
      in_transit_kg: round2(inTransit.reduce((s, l: any) => s + Number(l.dubai_weight_kg || 0), 0)),
      awaiting_weigh: arrived.reduce((s, l: any) => s + l.awaiting_weigh, 0),
      ...handover, awaiting_delivery: handover.ready_lines,
      received_today_lines: received[0].lines, received_today_cartons: received[0].cartons, received_today_parcels: received[0].parcels,
    },
  }
  if (!can.money) return result
  // Profit of the latest loads that have left the origin, and what customers owe.
  const latest = await admin.from('cargo_loads').select('*').neq('status', 'receiving')
    .order('opened_at', { ascending: false }).order('id').limit(8)
  if (latest.error) throw latest.error
  const priced = (latest.data ?? []).slice(0, 8)
  // At most eight loads, one paged item query and one rate lookup per
  // distinct route. Never merge groups across routes with the same goods.
  const routeKey = (l:any) => `${originOf(l)}/${modeOf(l)}`
  const routes = new Map<string,any>(priced.map((l:any)=>[routeKey(l),l]))
  const month = today.slice(0, 8) + '01'
  const [items, rates, debts, pm] = await Promise.all([
    !priced.length ? [] : reportRows(() => admin.from('cargo_load_items')
      .select('id,load_id,item_type,boxes,pieces,weight_kg,cbm,amount_usd,rate_usd_per_kg,payment_status,directory_customer_id,customer_label', { count:'exact' })
      .in('load_id', priced.map((l:any)=>l.id))),
    Promise.all([...routes].map(async ([key,l]) => [key, await rateCard(admin,originOf(l),modeOf(l))] as const)),
    debtsView(admin,can),
    reportRows(() => admin.from('cargo_payments').select('id,amount_usd,received_on,voided_at',{count:'exact'})
      .gte('received_on',month).is('voided_at',null)),
  ])
  const cards = new Map(rates)
  const grouped = new Map<string,any[]>()
  for (const i of items) {
    if (!grouped.has(i.load_id)) grouped.set(i.load_id,[])
    grouped.get(i.load_id)!.push(i)
  }
  const profit = []
  for (const l of priced) {
    const t: any = loadSummary(l, grouped.get(l.id) || [], cards.get(routeKey(l))!, can).total
    profit.push({ id: l.id, load_code: l.load_code, status: l.status, origin: originOf(l), mode: modeOf(l), opened_at: l.opened_at, lines: t.lines,
      amount_usd: t.amount_usd, carrier_cost_usd: t.carrier_cost_usd, profit_usd: t.profit_usd, paid_usd: t.paid_usd, unpriced: t.unpriced, unweighed: t.unweighed,
      margin_state:t.margin_state, missing_carrier_rates: t.missing_carrier_rates })
  }
  const live = pm.filter(p => !p.voided_at && String(p.received_on) >= month && String(p.received_on) <= today)
  result.money = {
    loads: profit,
    total_due_usd: debts.total_due_usd, debtors: debts.debtors.length, top_debtors: debts.debtors.slice(0, 10),
    paid_today_usd: round2(live.filter((p: any) => p.received_on === today).reduce((s: number, p: any) => s + Number(p.amount_usd || 0), 0)),
    paid_month_usd: round2(live.reduce((s: number, p: any) => s + Number(p.amount_usd || 0), 0)),
  }
  return result
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) })
  try {
    const { admin, staff, can } = await actor(req)
    const url = new URL(req.url)
    if (req.method === 'GET') {
      const view = text(url.searchParams.get('view')) || 'loads'
      if (view === 'loads') return json(req, { ok: true, can, ...(await listLoads(admin, can, url)) })
      if (view === 'warehouse') return json(req, { ok: true, can, ...(await warehouseStock(admin, can, url)) })
      if (view === 'load') return json(req, { ok: true, can, ...(await loadDetail(admin, can, uuid(url.searchParams.get('id'), 'Load id'))) })
      if (view === 'loading') return json(req, {ok:true, board:await loadingBoard(admin,staff,can,url)})
      if (view === 'packing') return json(req, { ok: true, ...(await packingView(admin, can, uuid(url.searchParams.get('id'), 'Line'))) })
      if (view === 'item' && url.searchParams.get('intake_counts') === '1')
        return json(req, { ok: true, ...(await intakeCounts(admin, can, uuid(url.searchParams.get('id'), 'Line'))) })
      if (view === 'item') return json(req, { ok: true, can, ...(await itemDetail(admin, can, uuid(url.searchParams.get('id'), 'Line'), url.searchParams.get('photo_map') === '1')) })
      if (view === 'rate_coverage') return json(req, { ok: true, routes: await rateCoverage(admin, can) })
      if (view === 'rates') return json(req, { ok: true, can, ...(await rates(admin, can, url.searchParams.get('origin') || 'dubai', url.searchParams.get('mode') || 'land', url.searchParams.get('names_only') === '1')) })
      if (view === 'customer') return json(req, { ok: true, ...(await customerLookup(admin, can, url)) })
      if (view === 'parcel') return json(req, { ok: true, ...(await parcelLookup(admin, can, url)) })
      if (view === 'delivery') return json(req, { ok: true, can, ...(await deliveryLookup(admin, can, url)) })
      if (view === 'account') return json(req, { ok: true, can, ...(await accountView(admin, can, url)) })
      if (view === 'customer_activity') return json(req, { ok: true, ...(await customerActivity(admin, can)) })
      if (view === 'account_summary') return json(req, { ok: true, summary: await accountSummary(admin, can) })
      if (view === 'debts') return json(req, { ok: true, can, ...(await debtsView(admin, can)) })
      if (view === 'dashboard') return json(req, { ok: true, can, ...(await dashboard(admin, can)) })
      if (view === 'prealerts') return json(req, { ok: true, ...(await prealertList(admin, can, url)) })
      throw bad('Unknown view')
    }
    if (req.method !== 'POST') throw new Fail(405, 'Method not allowed')
    const type = String(req.headers.get('content-type') || '').toLowerCase()
    if (type.startsWith('multipart/form-data')) {
      const form = await req.formData()
      const action = text(form.get('action'))
      if (action === 'receive_photo_batch') return json(req, { ok: true, ...(await originReceive(admin, staff, can, form)) })
      if (action === 'dubai_receive' || action === 'receive') return json(req, { ok: true, ...(await originReceive(admin, staff, can, form)) })
      if (action === 'erbil_register_line') return json(req, { ok: true, ...(await registerErbilLine(admin, staff, can, form)) })
      if (action === 'erbil_arrive') return json(req, { ok: true, ...(await erbilArrive(admin, staff, can, form)) })
      if (action === 'deliver') return json(req, { ok: true, ...(await deliver(admin, staff, can, form)) })
      throw bad('Unknown action')
    }
    let body: any
    try { body = await req.json() } catch { throw bad('Invalid JSON body') }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('Invalid JSON body')
    const action = text(body.action)
    const data = body.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : body
    if (action === 'erbil_tracking') return json(req, { ok: true, progress:await erbilTracking(admin, staff, can, data) })
    if (action === 'erbil_owner') return json(req, { ok: true, ...(await waybillOwner(admin, staff, can, data)) })
    if (action === 'locate_stock') return json(req, { ok: true, ...(await locateStock(admin, staff, can, data)) })
    if (action === 'create_load') return json(req, { ok: true, ...(await createLoad(admin, staff, can, data)) })
    if (action === 'erbil_register_load') return json(req, { ok: true, ...(await registerErbilLoad(admin, staff, can, data)) })
    if (action === 'erbil_check_labels') return json(req, { ok: true, ...(await checkErbilLabels(admin, staff, can, data)) })
    if (action === 'erbil_delete_load') return json(req, { ok: true, ...(await deleteErbilLoad(admin, staff, can, data)) })
    if (action === 'update_load') return json(req, { ok: true, ...(await updateLoad(admin, staff, can, data)) })
    if (action === 'check_loading_batch') return json(req,{ok:true,results:await loadingBatch(admin,staff,can,data)})
    if (action === 'check_loading' || action === 'undo_loading') {
      return json(req, {ok:true, scan:await checkLoading(admin,staff,can,data,action==='undo_loading')})
    }
    if (action === 'set_load_status') return json(req, { ok: true, ...(await setLoadStatus(admin, staff, can, data)) })
    if (action === 'dubai_photo_review') return json(req, {ok:true,review:await dubaiPhotoReview(admin,staff,can,data)})
    if (action === 'tag_photos') return json(req, { ok: true, ...(await tagPhotos(admin, staff, can, data)) })
    if (action === 'split_units') return json(req, { ok: true, ...(await splitUnits(admin, staff, can, data)) })
    if (action === 'update_item') return json(req, { ok: true, ...(await updateItem(admin, staff, can, data)) })
    if (action === 'mark_delivered') return json(req, { ok: true, ...(await markDelivered(admin, staff, can, data)) })
    if (action === 'remove_tracking') return json(req, { ok: true, ...(await removeTracking(admin, staff, can, data)) })
    if (action === 'replace_tracking') return json(req, { ok: true, ...(await replaceTracking(admin, staff, can, data)) })
    if (action === 'delete_item') return json(req, { ok: true, ...(await deleteItem(admin, staff, can, data)) })
    if (action === 'save_rate') return json(req, { ok: true, ...(await saveRate(admin, staff, can, data)) })
    if (action === 'save_customer_rate') return json(req, { ok: true, ...(await saveCustomerRate(admin, staff, can, data)) })
    if (action === 'remove_customer_rate') return json(req, { ok: true, ...(await removeCustomerRate(admin, staff, can, data)) })
    if (action === 'apply_rates') return json(req, { ok: true, ...(await applyRates(admin, staff, can, data)) })
    if (action === 'seal_carton' || action === 'reopen_carton') {
      return json(req, { ok: true, ...(await changePacking(admin, staff, can, data, action === 'reopen_carton')) })
    }
    if (action === 'stickers') return json(req, { ok: true, ...(await makeStickers(admin, staff, can, data)) })
    if (action === 'remove_stickers') return json(req, { ok: true, ...(await removeStickers(admin, staff, can, data)) })
    if (action === 'receipt_manifest') return json(req, {ok:true, board:await receiptManifest(admin,staff,can,data)})
    if (action === 'erbil_scan_batch') return json(req, { ok: true, results:await erbilBatch(req, admin, staff, can, data) })
    if (action === 'erbil_scan_line') return json(req, { ok: true, receipt_batch:RECEIPT_BATCH, ...(await erbilScan(admin, staff, can, data, true)) })
    if (action === 'erbil_scan') return json(req, { ok: true, receipt_batch:RECEIPT_BATCH, ...(await erbilScan(admin, staff, can, data)) })
    if (action === 'review_receive') return json(req, { ok: true, ...(await receiveSummary(admin, staff, can, data, true)) })
    if (action === 'receive_summary') return json(req, { ok: true, ...(await receiveSummary(admin, staff, can, data)) })
    if (action === 'record_payment') return json(req, { ok: true, ...(await recordPayment(admin, staff, can, data)) })
    if (action === 'void_payment') return json(req, { ok: true, ...(await voidPayment(admin, staff, can, data)) })
    if (action === 'prealert_add') return json(req, { ok: true, ...(await staffPrealertAdd(admin, staff, can, data)) })
    if (action === 'prealert_cancel') return json(req, { ok: true, ...(await staffPrealertCancel(admin, staff, can, data)) })
    throw bad('Unknown action')
  } catch (e) {
    return failure(req, e)
  }
})
