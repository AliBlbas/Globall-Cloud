import { assuredUser } from '../_shared/assured-user.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'

const ORIGINS = new Set(['https://globallcloud.com', 'https://globall-cloud.pages.dev'])
const STAFF = new Set([
  'super_admin',
  'admin',
  'accountant',
  'finance',
  'warehouse',
  'warehouse_china',
  'warehouse_uae',
  'warehouse_erbil',
  'operations',
  'driver',
  'delivery',
])
const WRITE_ADMIN = new Set(['super_admin', 'admin'])
const WRITE_FINANCE = new Set(['super_admin', 'admin', 'accountant', 'finance'])
const WRITE_WAREHOUSE = new Set([
  'super_admin',
  'admin',
  'warehouse',
  'warehouse_china',
  'warehouse_uae',
  'warehouse_erbil',
  'operations',
  'delivery',
])

const cors = (req: Request) => ({
  'Access-Control-Allow-Origin': ORIGINS.has(req.headers.get('origin') || '')
    ? req.headers.get('origin')!
    : 'https://globall-cloud.pages.dev',
  'Access-Control-Allow-Headers':
    'authorization,apikey,content-type,x-client-info,x-supabase-auth-token,x-idempotency-key',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Cache-Control': 'no-store',
  'Vary': 'Origin',
  'X-Content-Type-Options': 'nosniff',
})
const json = (req: Request, b: unknown, status = 200) =>
  new Response(JSON.stringify(b), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(req) },
  })
const txt = (v: unknown) => {
  const s = String(v ?? '').trim()
  return s || null
}
const num = (v: unknown) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const gc = (v: unknown) => {
  const s = txt(v)
  if (!s) return null
  const n = s.normalize('NFKC').toUpperCase().replace(/[–—−]/g, '-').replace(/\s+/g, '')
  return /^GC-[A-Z0-9-]{2,30}$/.test(n) ? n : null
}
const companyOperations = (a: { role: string; staff: { branch?: string | null } }) =>
  (WRITE_ADMIN.has(a.role) || a.staff.branch === 'all') && !['driver', 'delivery'].includes(a.role)

async function actor(req: Request) {
  const url = Deno.env.get('SUPABASE_URL') || ''
  const anon = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || ''
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || Deno.env.get('SUPABASE_SECRET_KEY') || ''
  const auth = req.headers.get('authorization') || ''
  if (!url || !anon || !service || !/^Bearer\s+/i.test(auth)) throw new Error('Unauthorized')
  const ac = createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: auth } },
  })
  const { data: u, error: ue } = await assuredUser(req, ac.auth.getUser())
  if (ue || !u.user) throw new Error('Unauthorized')
  const db = createClient(url, service, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  const { data: staff, error: se } = await db.from('staff').select('id,full_name,role,branch,is_active,email').eq(
    'id',
    u.user.id,
  ).maybeSingle()
  if (se) throw se
  if (!staff?.is_active || !STAFF.has(String(staff.role))) throw new Error('Forbidden')
  return { db, user: u.user, staff, role: String(staff.role) }
}
async function audit(a: any, action: string, target: string | null, details: any = {}) {
  await a.db.from('staff_activity_log').insert({
    staff_id: a.staff.id,
    staff_name: a.staff.full_name,
    action,
    target_id: target,
    details: JSON.stringify(details),
  })
}
async function listShipments(a: any) {
  const { data, error } = await a.db.from('shipments').select(
    'id,tracking_number,tracking_id,customer_name,customer_phone,customer_email,customer_gc_code,directory_customer_id,origin,destination,origin_key,dest_key,route,type,transport_mode,status,operational_status,created_at,updated_at,eta,total_amount,paid_amount,current_step_index,step_dates,items_count,weight_kg,actual_weight_kg,volume_cbm,length_cm,width_cm,height_cm,volumetric_weight_kg,chargeable_weight_kg,origin_warehouse,destination_warehouse,cargo_description,carton_count,current_location_label,tracking_updated_at,branch,batch_code,priority,assigned_staff_id,archived_at',
  ).order('created_at', { ascending: false }).limit(2000)
  if (error) throw error
  return data || []
}
async function shipment(a: any, id: string) {
  const [
    { data: s, error: se },
    { data: p, error: pe },
    { data: e, error: ee },
    { data: r, error: re },
    { data: i, error: ie },
    { data: l, error: le },
  ] = await Promise.all([
    a.db.from('shipments').select('*').eq('id', id).maybeSingle(),
    a.db.from('shipment_packages').select('*').eq('shipment_id', id).order('created_at', { ascending: false }),
    a.db.from('shipment_tracking_events').select('*').eq('shipment_id', id).order('created_at', { ascending: false }),
    a.db.from('warehouse_receipts').select('*').eq('shipment_id', id).order('received_at', { ascending: false }),
    a.db.from('shipment_insurance').select('*').eq('shipment_id', id).order('purchased_at', { ascending: false }),
    a.db.from('shipment_financial_ledger').select('*').eq('shipment_id', id).order('created_at', {
      ascending: false,
    }),
  ])
  if (se) throw se
  if (pe) throw pe
  if (ee) throw ee
  if (re) throw re
  if (ie) throw ie
  if (le) throw le
  if (!s) throw new Error('Shipment not found')
  return { shipment: s, packages: p || [], events: e || [], receipts: r || [], insurance: i || [], ledger: l || [] }
}
async function customers(a: any) {
  const { data, error } = await a.db.from('customer_directory').select('*').order('created_at', { ascending: false })
    .limit(5000)
  if (error) throw error
  return data || []
}
async function pricing(a: any) {
  const [r, f, pr] = await Promise.all([
    a.db.from('pricing_rates').select('*').order('origin_key').order('transport_mode').order('product_type'),
    a.db.from('exchange_rates').select('*').order('created_at', { ascending: false }).limit(50),
    a.db.from('pricing_rules').select('*').order('created_at', { ascending: false }),
  ])
  if (r.error) throw r.error
  if (f.error) throw f.error
  if (pr.error) throw pr.error
  return { rates: r.data || [], exchange_rates: f.data || [], rules: pr.data || [] }
}
async function finance(a: any) {
  const [t, c, s] = await Promise.all([
    a.db.from('finance_transactions').select('*').order('created_at', { ascending: false }).limit(5000),
    a.db.from('customers').select('gc_code,name,balance,debt,status,created_at').limit(5000),
    a.db.from('v_financial_summary').select('*').limit(2000),
  ])
  if (t.error) throw t.error
  if (c.error) throw c.error
  const transactions = t.data || []
  const totals = transactions.reduce((x: any, row: any) => {
    const amount = Number(row.amount_usd || 0)
    const type = String(row.type || '').toLowerCase()
    if (['expense', 'cost', 'out'].includes(type)) x.expense += amount
    else x.income += amount
    return x
  }, { income: 0, expense: 0 })
  const debt = (c.data || []).reduce((n: any, r: any) => n + Math.max(0, Number(r.debt || 0)), 0)
  return {
    transactions,
    customers: c.data || [],
    summary: s.data || [],
    totals: { ...totals, profit: totals.income - totals.expense, outstanding_debt: debt },
  }
}
async function alerts(a: any) {
  const role = a.role
  const { data, error } = await a.db.from('staff_alerts').select('*').order('created_at', { ascending: false }).limit(
    500,
  )
  if (error) throw error
  return (data || []).filter((x: any) => {
    const audience = x.audience_role ? String(x.audience_role) : null
    const read = Array.isArray(x.read_by) && x.read_by.map(String).includes(String(a.staff.id))
    return (!audience || audience === role) && !read
  })
}
async function warehouses(a: any) {
  const [w, r, m] = await Promise.all([
    a.db.from('warehouse_locations').select('*').order('city').order('name'),
    a.db.from('warehouse_receipts').select('*').order('received_at', { ascending: false }).limit(500),
    a.db.from('warehouse_movements').select('*').order('scanned_at', { ascending: false }).limit(500),
  ])
  if (w.error) throw w.error
  if (r.error) throw r.error
  if (m.error) throw m.error
  return { warehouses: w.data || [], receipts: r.data || [], movements: m.data || [] }
}
async function requests(a: any) {
  const [q, r] = await Promise.all([
    a.db.from('quote_requests').select('*').order('created_at', { ascending: false }).limit(500),
    a.db.from('admin_action_requests').select('*').order('created_at', { ascending: false }).limit(500),
  ])
  if (q.error) throw q.error
  if (r.error) throw r.error
  return { quote_requests: q.data || [], admin_requests: r.data || [] }
}
async function activity(a: any) {
  const { data, error } = await a.db.from('staff_activity_log').select('*').order('created_at', { ascending: false })
    .limit(1000)
  if (error) throw error
  return data || []
}
async function chat(a: any, customer = false) {
  if (customer) {
    const { data: t, error: te } = await a.db.from('customer_chat_threads').select('*').order('last_message_at', {
      ascending: false,
    }).limit(500)
    if (te) throw te
    const ids = (t || []).map((x: any) => x.id)
    let messages: any[] = []
    if (ids.length) {
      const r = await a.db.from('customer_chat_messages').select('*').in('thread_id', ids).order('created_at', {
        ascending: true,
      })
      if (r.error) throw r.error
      messages = r.data || []
    }
    return { threads: t || [], messages }
  }
  const { data: rooms, error: re } = await a.db.from('staff_chat_rooms').select('*').order('updated_at', {
    ascending: false,
  })
  if (re) throw re
  const ids = (rooms || []).map((x: any) => x.id)
  let messages: any[] = []
  if (ids.length) {
    const r = await a.db.from('staff_chat_messages').select('*').in('room_id', ids).order('created_at', {
      ascending: true,
    }).limit(3000)
    if (r.error) throw r.error
    messages = r.data || []
  }
  return { rooms: rooms || [], messages }
}
async function post(a: any, action: string, d: any) {
  if (
    ['shipment_update', 'tracking_add', 'warehouse_move', 'customer_chat_send'].includes(action) &&
    !companyOperations(a)
  ) {
    throw new Error('Branch permission required')
  }
  if (action === 'customer_update' || action === 'customer_disable' || action === 'customer_enable') {
    if (!WRITE_ADMIN.has(a.role)) throw new Error('Admin permission required')
    const id = txt(d.id)
    if (!id) throw new Error('Customer id is required')
    if (['email', 'phone', 'phone2', 'preferred_contact_channel'].some((key) => Object.hasOwn(d, key))) {
      throw new Error('Customer identity changes require account-admin permission')
    }
    const patch: any = { updated_at: new Date().toISOString() }
    if (action !== 'customer_disable') {
      for (
        const k of [
          'name',
          'city',
          'delivery_location',
          'note',
          'preferred_language',
        ]
      ) if (d[k] !== undefined) patch[k] = txt(d[k])
    }
    if (action === 'customer_disable') patch.is_active = false
    if (action === 'customer_enable') patch.is_active = true
    const { data: row, error } = await a.db.from('customer_directory').update(patch).eq('id', id).select('*').single()
    if (error) throw error
    await audit(a, `customer.${action.replace('customer_', '')}`, id, { is_active: patch.is_active })
    return { customer: row }
  }
  if (action === 'pricing_create' || action === 'pricing_update' || action === 'pricing_disable') {
    if (!['super_admin', 'admin', 'accountant'].includes(a.role)) throw new Error('Pricing permission required')
    if (action === 'pricing_create') {
      const amount = num(d.amount)
      if (amount === null || amount < 0) throw new Error('Invalid price')
      const rateKey = txt(d.rate_key) ||
        `${txt(d.transport_mode) || 'rate'}_${txt(d.origin_key) || 'origin'}_${
          txt(d.destination_key) || 'destination'
        }_${txt(d.product_type) || 'product'}`.toLowerCase().replace(/[^a-z0-9]+/g, '_')
      const { data: row, error } = await a.db.from('pricing_rates').insert({
        rate_key: rateKey,
        origin_key: txt(d.origin_key),
        destination_key: txt(d.destination_key),
        transport_mode: txt(d.transport_mode),
        product_type: txt(d.product_type),
        unit: txt(d.unit) || 'kg',
        amount,
        currency: txt(d.currency) || 'USD',
        transit_min_days: num(d.transit_min_days),
        transit_max_days: num(d.transit_max_days),
        effective_from: txt(d.effective_from) || new Date().toISOString().slice(0, 10),
        is_active: d.is_active !== false,
        notes: txt(d.notes),
        markup_percent: num(d.markup_percent) || 0,
        created_by: a.staff.id,
        updated_by: a.staff.id,
      }).select('*').single()
      if (error) throw error
      await audit(a, 'pricing.create', row.id, { rate_key: rateKey, amount })
      return { rate: row }
    }
    const id = txt(d.id)
    if (!id) throw new Error('Rate id is required')
    const patch: any = { updated_at: new Date().toISOString(), updated_by: a.staff.id }
    if (d.amount !== undefined) patch.amount = num(d.amount)
    if (d.transit_min_days !== undefined) patch.transit_min_days = num(d.transit_min_days)
    if (d.transit_max_days !== undefined) patch.transit_max_days = num(d.transit_max_days)
    if (d.notes !== undefined) patch.notes = txt(d.notes)
    if (d.markup_percent !== undefined) patch.markup_percent = num(d.markup_percent)
    if (action === 'pricing_disable') patch.is_active = false
    const { data: row, error } = await a.db.from('pricing_rates').update(patch).eq('id', id).select('*').single()
    if (error) throw error
    await audit(a, `pricing.${action.replace('pricing_', '')}`, id, { patch })
    return { rate: row }
  }
  if (action === 'fx_set') {
    if (!['super_admin', 'admin', 'accountant'].includes(a.role)) throw new Error('Pricing permission required')
    const rate = num(d.usd_to_iqd)
    if (rate === null || rate <= 0) throw new Error('Invalid USD/IQD rate')
    const { data: row, error } = await a.db.from('exchange_rates').insert({
      usd_to_iqd: rate,
      rate,
      base_currency: 'USD',
      quote_currency: 'IQD',
      source: txt(d.source) || 'manual',
      effective_on: new Date().toISOString().slice(0, 10),
      effective_from: new Date().toISOString().slice(0, 10),
      is_active: true,
      updated_by: a.staff.id,
      updated_at: new Date().toISOString(),
    }).select('*').single()
    if (error) throw error
    await audit(a, 'fx.update', row.id, { rate })
    return { rate: row }
  }
  if (action === 'shipment_update') {
    if (
      !['super_admin', 'admin', 'operations', 'warehouse', 'warehouse_china', 'warehouse_uae', 'warehouse_erbil']
        .includes(a.role)
    ) throw new Error('Shipment permission required')
    const id = txt(d.id)
    if (!id) throw new Error('Shipment id is required')
    const actual = num(d.actual_weight_kg), l = num(d.length_cm), w = num(d.width_cm), h = num(d.height_cm)
    const volumetric = l && w && h ? l * w * h / 6000 : null
    const charge = d.chargeable_weight_kg === undefined
      ? Math.max(Number(actual || 0), Number(volumetric || 0))
      : num(d.chargeable_weight_kg)
    const patch: any = {
      updated_at: new Date().toISOString(),
      status: txt(d.status),
      operational_status: txt(d.operational_status || d.status),
      transport_mode: txt(d.transport_mode),
      origin_warehouse: txt(d.origin_warehouse),
      destination_warehouse: txt(d.destination_warehouse),
      cargo_description: txt(d.cargo_description),
      carton_count: num(d.carton_count),
      actual_weight_kg: actual,
      length_cm: l,
      width_cm: w,
      height_cm: h,
      volumetric_weight_kg: volumetric,
      chargeable_weight_kg: charge,
    }
    const { data: row, error } = await a.db.from('shipments').update(patch).eq('id', id).select('*').single()
    if (error) throw error
    await audit(a, 'shipment.update', id, { patch })
    return { shipment: row }
  }
  if (action === 'tracking_add') {
    if (
      ![
        'super_admin',
        'admin',
        'operations',
        'warehouse',
        'warehouse_china',
        'warehouse_uae',
        'warehouse_erbil',
        'driver',
        'delivery',
      ].includes(a.role)
    ) throw new Error('Tracking permission required')
    const id = txt(d.shipment_id)
    if (!id) throw new Error('Shipment id is required')
    const event = {
      shipment_id: id,
      status_key: txt(d.status_key || d.status) || 'in_transit',
      title: txt(d.title) || 'Tracking update',
      note: txt(d.note),
      location_label: txt(d.location_label),
      lat: num(d.lat),
      lng: num(d.lng),
      occurred_at: txt(d.occurred_at) || new Date().toISOString(),
      photos: Array.isArray(d.photos) ? d.photos : [],
      created_by: a.staff.id,
      created_by_name: a.staff.full_name,
      is_public: d.is_public !== false,
      metadata: d.metadata && typeof d.metadata === 'object' ? d.metadata : {},
    }
    const { data: ev, error: ee } = await a.db.from('shipment_tracking_events').insert(event).select('*').single()
    if (ee) throw ee
    await a.db.from('shipments').update({
      operational_status: event.status_key,
      current_location_label: event.location_label,
      tracking_updated_at: event.occurred_at,
      updated_at: new Date().toISOString(),
    }).eq('id', id)
    const { data: s } = await a.db.from('shipments').select(
      'customer_user_id,customer_gc_code,customer_name,customer_phone,customer_email',
    ).eq('id', id).maybeSingle()
    if (s?.customer_user_id) {
      await a.db.from('customer_notifications').insert({
        customer_user_id: s.customer_user_id,
        shipment_id: id,
        kind: 'tracking_update',
        event_key: `tracking:${id}:${ev.id}`,
        title: event.title,
        body: event.note || event.location_label || event.status_key,
        action_url: `/track?gc=${encodeURIComponent(s.customer_gc_code || '')}`,
      }).then(() => {})
    }
    await audit(a, 'tracking.add', id, { event_id: ev.id, status_key: event.status_key })
    return { event: ev }
  }
  if (action === 'warehouse_move') {
    if (!WRITE_WAREHOUSE.has(a.role)) throw new Error('Warehouse permission required')
    const shipmentId = txt(d.shipment_id) || null
    const packageId = txt(d.package_id) || null
    const receiptId = txt(d.receipt_id) || null
    const r = await a.db.rpc('record_warehouse_movement', {
      p_actor_id: a.staff.id,
      p_shipment_id: shipmentId,
      p_package_id: packageId,
      p_receipt_id: receiptId,
      p_from_hub: txt(d.from_hub),
      p_to_hub: txt(d.to_hub) || txt(d.location),
      p_movement_type: txt(d.movement_type) || 'transfer',
      p_scan_code: gc(d.scan_code),
      p_notes: txt(d.notes),
      p_metadata: d.metadata && typeof d.metadata === 'object' ? d.metadata : {},
      p_idempotency_key: txt(d.idempotency_key) || crypto.randomUUID(),
    })
    if (r.error) throw r.error
    await audit(a, 'warehouse.move', shipmentId, { movement: r.data })
    return { movement: r.data }
  }
  if (action === 'alert_create' || action === 'alert_read') {
    if (!WRITE_ADMIN.has(a.role)) throw new Error('Admin permission required')
    if (action === 'alert_create') {
      const { data: row, error } = await a.db.from('staff_alerts').insert({
        kind: txt(d.kind) || 'info',
        title: txt(d.title) || 'Alert',
        body: txt(d.body),
        entity_type: txt(d.entity_type),
        entity_id: txt(d.entity_id),
        action_url: txt(d.action_url),
        severity: txt(d.severity) || 'normal',
        audience_role: txt(d.audience_role),
        read_by: [],
      }).select('*').single()
      if (error) throw error
      await audit(a, 'alert.create', row.id, { severity: row.severity })
      return { alert: row }
    }
    const id = txt(d.id)
    if (!id) throw new Error('Alert id is required')
    const { data: row, error } = await a.db.from('staff_alerts').select('read_by').eq('id', id).single()
    if (error) throw error
    const readBy = Array.isArray(row.read_by) ? row.read_by.map(String) : []
    if (!readBy.includes(String(a.staff.id))) readBy.push(String(a.staff.id))
    const u = await a.db.from('staff_alerts').update({ read_by: readBy }).eq('id', id)
    if (u.error) throw u.error
    return { ok: true }
  }
  if (action === 'finance_create' || action === 'finance_update') {
    if (!WRITE_FINANCE.has(a.role)) throw new Error('Finance permission required')
    if (action === 'finance_create') {
      const amount = num(d.amount_usd)
      if (amount === null || amount < 0) throw new Error('Invalid finance amount')
      const { data: row, error } = await a.db.from('finance_transactions').insert({
        type: txt(d.type) || 'income',
        gc_code: gc(d.gc_code),
        amount_usd: amount,
        created_at: txt(d.created_at) || new Date().toISOString(),
      }).select('*').single()
      if (error) throw error
      await audit(a, 'finance.create', row.id, { type: row.type, amount_usd: amount })
      return { transaction: row }
    }
    const id = txt(d.id)
    const amount = num(d.amount_usd)
    if (!id || amount === null || amount < 0) throw new Error('Invalid finance data')
    const { data: row, error } = await a.db.from('finance_transactions').update({
      type: txt(d.type) || 'income',
      gc_code: gc(d.gc_code),
      amount_usd: amount,
    }).eq('id', id).select('*').single()
    if (error) throw error
    await audit(a, 'finance.update', id, { amount_usd: amount })
    return { transaction: row }
  }
  if (action === 'staff_chat_send' || action === 'customer_chat_send') {
    if (
      ![
        'super_admin',
        'admin',
        'accountant',
        'finance',
        'warehouse',
        'warehouse_china',
        'warehouse_uae',
        'warehouse_erbil',
        'operations',
        'driver',
        'delivery',
      ].includes(a.role)
    ) throw new Error('Chat permission required')
    const body = txt(d.body)
    if (!body) throw new Error('Message body is required')
    if (action === 'staff_chat_send') {
      let room = txt(d.room_id)
      if (!room) {
        const r = await a.db.from('staff_chat_rooms').insert({
          slug: `room-${crypto.randomUUID().slice(0, 8)}`,
          name: txt(d.room_name) || 'Staff',
          description: txt(d.description),
          is_active: true,
          created_by: a.staff.id,
        }).select('id').single()
        if (r.error) throw r.error
        room = r.data.id
      }
      const r = await a.db.from('staff_chat_messages').insert({
        room_id: room,
        sender_id: a.staff.id,
        body,
        client_message_id: txt(d.client_message_id),
      }).select('*').single()
      if (r.error) throw r.error
      await a.db.from('staff_chat_rooms').update({ updated_at: new Date().toISOString() }).eq('id', room)
      return { message: r.data, room_id: room }
    }
    const customerId = txt(d.customer_user_id)
    if (!customerId) throw new Error('Customer user id is required')
    let thread = txt(d.thread_id)
    if (!thread) {
      const r = await a.db.from('customer_chat_threads').insert({
        customer_user_id: customerId,
        gc_code: gc(d.gc_code),
        subject: txt(d.subject) || 'Support',
        status: 'open',
        priority: txt(d.priority) || 'normal',
        assigned_staff_id: a.staff.id,
      }).select('id').single()
      if (r.error) throw r.error
      thread = r.data.id
    }
    const r = await a.db.from('customer_chat_messages').insert({
      thread_id: thread,
      sender_user_id: a.user.id,
      sender_type: 'staff',
      body,
      attachments: Array.isArray(d.attachments) ? d.attachments : [],
    }).select('*').single()
    if (r.error) throw r.error
    await a.db.from('customer_chat_threads').update({
      last_message_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      assigned_staff_id: a.staff.id,
    }).eq('id', thread)
    return { message: r.data, thread_id: thread }
  }
  if (action === 'profile_update') {
    const patch: any = { updated_at: new Date().toISOString() }
    for (const k of ['full_name', 'job_title', 'phone', 'locale', 'timezone']) {
      if (d[k] !== undefined) patch[k] = txt(d[k])
    }
    if (d.full_name !== undefined) {
      const s = await a.db.from('staff').update({
        full_name: txt(d.full_name) || a.staff.full_name,
        updated_at: new Date().toISOString(),
      }).eq('id', a.staff.id)
      if (s.error) throw s.error
    }
    const p: any = {
      staff_id: a.staff.id,
      ...Object.fromEntries(Object.entries(patch).filter(([k]) => k !== 'full_name')),
    }
    const r = await a.db.from('staff_profiles').upsert(p, { onConflict: 'staff_id' })
    if (r.error) throw r.error
    await audit(a, 'profile.update', a.staff.id, { fields: Object.keys(d) })
    return { ok: true }
  }
  if (action === 'password_change') {
    const password = txt(d.password)
    if (!password || password.length < 12) throw new Error('Invalid password. Use at least 12 characters')
    const r = await a.db.auth.admin.updateUserById(a.user.id, { password })
    if (r.error) throw r.error
    await audit(a, 'profile.password_change', a.staff.id, {})
    return { ok: true }
  }
  throw new Error('Unsupported action')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) })
  if (req.method !== 'GET' && req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405)
  try {
    const a = await actor(req)
    const u = new URL(req.url)
    if (req.method === 'GET') {
      const kind = txt(u.searchParams.get('kind')) || 'overview'
      // This compatibility route has no branch selector. A scoped employee
      // uses the current branch-aware endpoints for operational lists.
      if (
        ['shipment', 'shipments', 'customers', 'requests', 'warehouses', 'customer-chat'].includes(kind) &&
        !companyOperations(a)
      ) throw new Error('Forbidden')
      if (kind === 'finance' && !WRITE_FINANCE.has(a.role)) throw new Error('Finance permission required')
      if (kind === 'activity' && !WRITE_ADMIN.has(a.role)) throw new Error('Admin permission required')
      if (kind === 'shipments') return json(req, { items: await listShipments(a) })
      if (kind === 'shipment') return json(req, await shipment(a, txt(u.searchParams.get('id')) || ''))
      if (kind === 'customers') return json(req, { items: await customers(a) })
      if (kind === 'pricing') return json(req, await pricing(a))
      if (kind === 'finance') return json(req, await finance(a))
      if (kind === 'alerts') return json(req, { items: await alerts(a) })
      if (kind === 'warehouses') return json(req, await warehouses(a))
      if (kind === 'requests') return json(req, await requests(a))
      if (kind === 'activity') return json(req, { items: await activity(a) })
      if (kind === 'staff-chat') return json(req, await chat(a, false))
      if (kind === 'customer-chat') return json(req, await chat(a, true))
      if (kind === 'profile') return json(req, { staff: a.staff })
      return json(req, { ok: true, service: 'staff-production-api', role: a.role, time: new Date().toISOString() })
    }
    const body = await req.json().catch(() => ({}))
    const action = txt(body?.action) || ''
    // Account binding, identity checks and recovery belong to account-admin.
    // Never resolve an auth ID from a client-provided directory ID here.
    if (action === 'customer_create' || action === 'customer_reset_password') {
      return json(req, {
        error: 'Use the customer directory and verified activation flow',
        code: 'account_admin_required',
      }, 410)
    }
    return json(req, await post(a, action, body?.data || {}))
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e)
    const status = /Unauthorized/i.test(m)
      ? 401
      : /Forbidden|permission/i.test(m)
      ? 403
      : /required|Invalid|Unsupported|not found/i.test(m)
      ? 400
      : 500
    return json(req, { error: status === 500 ? 'Service unavailable' : m }, status)
  }
})
