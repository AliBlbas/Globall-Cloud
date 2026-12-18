import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { assuredUser } from '../_shared/assured-user.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'

type Json = Record<string, unknown>
type Service = SupabaseClient
type Staff = { id: string, role: string, branch: string | null }

// Keep read scope aligned with staff-command-v5, not shipment editor write scope.
const STAFF_ROLES = new Set(['super_admin','admin','accountant','finance','warehouse','warehouse_china','warehouse_uae','warehouse_erbil','operations','driver','delivery'])
const FINANCE_ROLES = new Set(['super_admin','admin','accountant','finance'])
const NO_BRANCH_LIMIT = new Set(['super_admin','admin','accountant','finance'])
const FIXED_BRANCH: Record<string, string> = { warehouse_china: 'china', warehouse_uae: 'dubai', warehouse_erbil: 'erbil' }

function staffShipmentBranch(staff: Staff): string | null {
  if (NO_BRANCH_LIMIT.has(staff.role)) return null
  if (FIXED_BRANCH[staff.role]) return FIXED_BRANCH[staff.role]
  const branch = String(staff.branch || 'all').normalize('NFKC').trim().toLowerCase()
  return branch && branch !== 'all' ? branch : null
}

function staffCanReadShipment(staff: Staff | null, shipment: Record<string, unknown>): boolean {
  if (!staff) return false
  const branch = staffShipmentBranch(staff)
  // Match the canonical query's exact branch comparison; missing branches do
  // not belong to a limited staff member. Unrestricted roles retain all rows.
  return branch === null || shipment.branch === branch
}

// Tracking lookups:
// - A tracking ID (GC-YYYY-xxxxxxxx) or a shipment UUID is a capability token:
//   anyone who holds it may see the public timeline of that one shipment.
// - A customer GC code (GC-1005) is guessable, so it only resolves for the
//   signed-in owner of that customer account or for active staff. Guests get
//   401 before any directory lookup, so codes cannot be enumerated.
const ALLOWED_ORIGINS = new Set(['https://globallcloud.com', 'https://globall-cloud.pages.dev'])
const WINDOW_SECONDS = 10 * 60
const MAX_PER_WINDOW = 60
const RATE_LIMIT_PREFIX = 'globall-cloud:public-track:v1:'
const SHIPMENT_FIELDS = 'id,tracking_id,customer_user_id,customer_name,customer_phone,customer_email,notes,origin_key,dest_key,type,status,weight_kg,volume_cbm,items_count,total_amount,paid_amount,current_step_index,step_dates,eta,directory_customer_id,step_photos,batch_code,branch,created_at,current_location_label,transport_mode,tracking_updated_at,archived_at,currency,external_reference'

const cors = (req: Request) => {
  const origin = req.headers.get('origin') || ''
  return {
    'Content-Type': 'application/json; charset=utf-8',
    ...(ALLOWED_ORIGINS.has(origin) ? { 'Access-Control-Allow-Origin': origin } : {}),
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-auth-token',
    'Access-Control-Allow-Methods': 'GET,OPTIONS',
    'Cache-Control': 'no-store',
    'Vary': 'Origin',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
  }
}

const json = (req: Request, body: Json, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: cors(req),
})

const env = (name: string) => {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`${name} is not configured`)
  return value
}

const clientKey = (req: Request) => {
  const forwarded = req.headers.get('cf-connecting-ip')
    || req.headers.get('x-forwarded-for')
    || req.headers.get('x-real-ip')
    || 'unknown'
  return forwarded.split(',')[0].trim().slice(0, 80) || 'unknown'
}

const sha256Hex = async (value: string) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

const normalizeGcCode = (value: string) => value.trim().replace(/\s+/g, '-').toUpperCase()
const isGcCode = (value: string) => /^GC-\d{1,6}$/.test(value)
const isUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
const isDelivered = (shipment: Record<string, unknown>) => (
  Number(shipment.current_step_index || 0) >= 5
  || Boolean((shipment.step_dates as Record<string, unknown> | null)?.delivered)
  || ['delivered', 'completed'].includes(String(shipment.status || '').toLowerCase())
)

async function rateAllowed(service: Service, req: Request) {
  const key = await sha256Hex(`${RATE_LIMIT_PREFIX}${clientKey(req)}`)
  const result = await service.rpc('consume_public_message_rate_limit', {
    p_key_hash: key,
    p_window_seconds: WINDOW_SECONDS,
    p_max_requests: MAX_PER_WINDOW,
  })
  if (result.error) throw result.error
  return result.data === true
}

async function getUser(req: Request) {
  const auth = req.headers.get('authorization') || ''
  if (!auth.toLowerCase().startsWith('bearer ')) return null
  const key = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY')
  if (!key) return null
  const client = createClient(env('SUPABASE_URL'), key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: auth } },
  })
  const { data } = await assuredUser(req, client.auth.getUser())
  return data.user || null
}

async function isActiveStaff(service: Service, userId: string): Promise<Staff | null> {
  const { data, error } = await service.from('staff').select('id,role,branch').eq('id', userId).eq('is_active', true).maybeSingle()
  if (error) throw error
  return data && STAFF_ROLES.has(String(data.role)) ? data : null
}

// The active customer account linked to this auth user, if any.
async function customerAccountFor(service: Service, userId: string) {
  const { data, error } = await service
    .from('customer_directory')
    .select('id,gc_code,code,is_active')
    .eq('auth_user_id', userId)
    .maybeSingle()
  if (error) throw error
  return data && data.is_active === true ? data : null
}

async function shipmentByToken(service: Service, lookup: string) {
  if (isUuid(lookup)) {
    const byId = await service.from('shipments').select(SHIPMENT_FIELDS).eq('id', lookup).maybeSingle()
    if (byId.error) throw byId.error
    if (byId.data) return { shipment: byId.data, trackingKey: 'shipment_id' }
  }
  const byTracking = await service.from('shipments').select(SHIPMENT_FIELDS).eq('tracking_id', lookup).maybeSingle()
  if (byTracking.error) throw byTracking.error
  return { shipment: byTracking.data || null, trackingKey: 'tracking_id' }
}

async function latestShipmentForCustomer(service: Service, customerId: string, staff: Staff | null = null) {
  let query = service
    .from('shipments')
    .select(SHIPMENT_FIELDS)
    .eq('directory_customer_id', customerId)
  const branch = staff ? staffShipmentBranch(staff) : null
  // Scope before the bounded window, latest selection and matching count.
  if (branch) query = query.eq('branch', branch)
  const shipments = await query
    .order('created_at', { ascending: false })
    .limit(50)
  if (shipments.error) throw shipments.error
  const ordered = [...(shipments.data || [])].sort((a, b) => {
    const activeDelta = Number(isDelivered(a)) - Number(isDelivered(b))
    if (activeDelta !== 0) return activeDelta
    return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
  })
  return { shipment: ordered[0] || null, matchingCount: ordered.length }
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin')
  if (origin && !ALLOWED_ORIGINS.has(origin)) return json(req, { error: 'Origin not allowed' }, 403)
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) })
  if (req.method !== 'GET') return json(req, { error: 'Method not allowed' }, 405)

  try {
    const service = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    })

    if (!(await rateAllowed(service, req))) return json(req, { error: 'Too many requests. Please try again later.' }, 429)

    const lookup = String(new URL(req.url).searchParams.get('id') || '').trim()
    if (!lookup || lookup.length > 128) return json(req, { error: 'Invalid tracking id' }, 400)

    const user = await getUser(req)
    const staff = user?.id ? await isActiveStaff(service, user.id) : null
    // Ownership is independent of staff role/branch, including dual accounts.
    const account = user?.id ? await customerAccountFor(service, user.id) : null

    let shipment: Record<string, unknown> | null = null
    let trackingKey = 'tracking_id'
    let customerCode: string | null = null
    let matchingCount = 0

    const gcCode = normalizeGcCode(lookup)
    if (isGcCode(gcCode)) {
      trackingKey = 'customer_code'
      if (!user?.id) {
        return json(req, { error: 'Login required', code: 'login_required', tracking_key: trackingKey }, 401)
      }
      let customer: { id: string, gc_code: string | null, code: string | null } | null = null
      const ownCode = account ? normalizeGcCode(String(account.gc_code || account.code || '')) : null
      if (account && ownCode === gcCode) {
        customer = account
      } else if (staff) {
        const directory = await service
          .from('customer_directory')
          .select('id,gc_code,code')
          .or(`gc_code.eq.${gcCode},code.ilike.${gcCode}`)
          .limit(1)
        if (directory.error) throw directory.error
        customer = (directory.data || [])[0] || null
      }
      // A signed-in customer asking for someone else's code gets the same answer
      // as a code that does not exist.
      if (!customer) return json(req, { error: 'Shipment not found', tracking_key: trackingKey }, 404)
      const latest = await latestShipmentForCustomer(service, customer.id, customer.id === account?.id ? null : staff)
      shipment = latest.shipment
      matchingCount = latest.matchingCount
      customerCode = customer.gc_code || customer.code || gcCode
    } else {
      const resolved = await shipmentByToken(service, lookup)
      shipment = resolved.shipment
      trackingKey = resolved.trackingKey
      matchingCount = shipment ? 1 : 0
    }

    if (!shipment) return json(req, { error: 'Shipment not found', tracking_key: trackingKey }, 404)

    const owner = Boolean(user?.id && (
      shipment.customer_user_id === user.id
      || (account && shipment.directory_customer_id === account.id)
    ))
    // A token remains public even for a staff caller outside its branch; it
    // must never promote that caller to privileged access for this shipment.
    const scopedStaff = staffCanReadShipment(staff, shipment)
    const privileged = scopedStaff || owner
    const seesMoney = owner || (scopedStaff && Boolean(staff && FINANCE_ROLES.has(staff.role)))

    const { data: eventRows, error: eventError } = await service
      .from('shipment_tracking_events')
      .select('id,status_key,title,note,location_label,lat,lng,occurred_at,photos,is_public,created_at')
      .eq('shipment_id', shipment.id)
      .eq('is_public', true)
      .order('occurred_at', { ascending: false })
      .limit(50)
    if (eventError) throw eventError

    return json(req, {
      tracking_key: trackingKey,
      customer_code: customerCode,
      matching_shipments_count: matchingCount,
      shipment: {
        id: shipment.id,
        tracking_id: shipment.tracking_id,
        status: shipment.status,
        customer_name: privileged ? shipment.customer_name : null,
        customer_phone: privileged ? shipment.customer_phone : null,
        customer_email: privileged ? shipment.customer_email : null,
        notes: privileged ? shipment.notes : null,
        origin_key: shipment.origin_key,
        dest_key: shipment.dest_key,
        type: shipment.type,
        weight_kg: shipment.weight_kg,
        volume_cbm: shipment.volume_cbm,
        items_count: shipment.items_count,
        total_amount: seesMoney ? shipment.total_amount : null,
        paid_amount: seesMoney ? shipment.paid_amount : null,
        current_step_index: shipment.current_step_index,
        step_dates: shipment.step_dates,
        eta: shipment.eta,
        customer_user_id: privileged ? shipment.customer_user_id : null,
        directory_customer_id: privileged ? shipment.directory_customer_id : null,
        step_photos: privileged ? shipment.step_photos : null,
        batch_code: privileged ? shipment.batch_code : null,
        branch: scopedStaff ? shipment.branch : null,
        created_at: shipment.created_at,
        current_location_label: shipment.current_location_label,
        transport_mode: shipment.transport_mode,
        tracking_updated_at: shipment.tracking_updated_at,
      },
      events: (eventRows || []).map((event) => ({
        id: event.id,
        status_key: event.status_key,
        title: event.title,
        note: event.note,
        location_label: event.location_label,
        lat: event.lat,
        lng: event.lng,
        occurred_at: event.occurred_at,
        photos: Array.isArray(event.photos) ? event.photos : [],
        created_at: event.created_at,
      })),
    })
  } catch (error) {
    console.error('public-track error', error instanceof Error ? error.message : error)
    return json(req, { error: 'Internal server error' }, 500)
  }
})
