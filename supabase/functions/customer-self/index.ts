import { changeOwnLogin } from '../_shared/own-login.ts'
import { importPhone } from '../_shared/phone.ts'
import { receiptCredits } from '../_shared/receipt-credits.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'

// Erbil time in Sorani with English digits, e.g. "14 کانوونی یەکەم 2026 · 12:30".
// Built by hand: the ku-IQ locale prints Kurmanji ("2026 M12 14 12:22 PM").
const CKB_MONTHS = ['کانوونی دووەم', 'شوبات', 'ئازار', 'نیسان', 'ئایار', 'حوزەیران', 'تەمووز', 'ئاب', 'ئەیلوول', 'تشرینی یەکەم', 'تشرینی دووەم', 'کانوونی یەکەم']
const ERBIL_PARTS = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Baghdad' })
function erbilTime(value: Date): string {
  if (Number.isNaN(value.getTime())) return '—'
  const part = Object.fromEntries(ERBIL_PARTS.formatToParts(value).map(({ type, value: v }) => [type, v]))
  return `${Number(part.day)} ${CKB_MONTHS[Number(part.month) - 1]} ${part.year} · ${part.hour}:${part.minute}`
}

const ORIGINS = new Set(['https://globallcloud.com', 'https://globall-cloud.pages.dev'])
const cors = (req: Request) => ({
  ...(ORIGINS.has(req.headers.get('origin') || '') ? {'Access-Control-Allow-Origin': req.headers.get('origin') || ''} : {}),
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-auth-token',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Cache-Control': 'no-store',
  'Vary': 'Origin',
})
const json = (req: Request, body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: {'Content-Type': 'application/json; charset=utf-8', ...cors(req)},
})
const env = (name: string) => {
  const value = Deno.env.get(name)
  if (!value) throw new Error(`${name} is not configured`)
  return value
}
const text = (value: unknown, max: number) => typeof value === 'string' ? value.trim().slice(0, max) : ''
// Who signs in with a GC code has an internal login address. It is nobody's mailbox: never shown, never saved.
const ownAddress = (value: unknown) => {
  const address = String(value ?? '').trim().toLowerCase()
  return address.endsWith('@customers.globall-cloud.internal') ? '' : address
}
const numberOrNull = (value: unknown, max: number) => {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 && number <= max ? number : null
}
const CARGO_PHOTO_BUCKET = 'customer-request-photos'
const CARGO_MSDS_BUCKET = 'customer-msds-documents'
const CARGO_MSDS_MAX_BYTES = 10 * 1024 * 1024
const CARGO_MSDS_MIMES_BY_EXTENSION: Record<string, string[]> = {
  pdf: ['application/pdf'],
  jpg: ['image/jpeg', 'image/jpg', 'image/pjpeg'],
  jpeg: ['image/jpeg', 'image/jpg', 'image/pjpeg'],
  png: ['image/png'],
  webp: ['image/webp'],
}
const WAREHOUSE_RECEIPT_BUCKET = 'warehouse-receipts'
const WAREHOUSE_RECEIPT_SIGNED_URL_TTL = 24 * 60 * 60
function warehouseReceiptStoragePath(value: unknown): string | null {
  const raw = String(value ?? '').trim()
  if (!raw) return null
  if (!/^https?:\/\//i.test(raw)) return decodeURIComponent(raw.replace(/^\/+/, ''))
  const markers = [
    `/storage/v1/object/public/${WAREHOUSE_RECEIPT_BUCKET}/`,
    `/storage/v1/object/sign/${WAREHOUSE_RECEIPT_BUCKET}/`,
    `/storage/v1/object/authenticated/${WAREHOUSE_RECEIPT_BUCKET}/`
  ]
  for (const marker of markers) {
    const index = raw.indexOf(marker)
    if (index >= 0) return decodeURIComponent(raw.slice(index + marker.length).split('?')[0])
  }
  return null
}
async function secureWarehouseReceiptPhotos(service: any, receipt: Record<string, any>): Promise<Record<string, any>> {
  const values = Array.isArray(receipt.photos) ? receipt.photos : []
  const paths = values.map(warehouseReceiptStoragePath).filter((value): value is string => Boolean(value))
  if (!paths.length) return { ...receipt, photos: [] }
  try {
    const { data, error } = await service.storage.from(WAREHOUSE_RECEIPT_BUCKET).createSignedUrls(paths, WAREHOUSE_RECEIPT_SIGNED_URL_TTL)
    if (error) throw error
    const photos = (data || []).map((item: any) => item?.signedUrl || null).filter((value: unknown): value is string => typeof value === 'string' && /^https?:\/\//i.test(value))
    return { ...receipt, photos }
  } catch (error) {
    console.warn('[customer-self] receipt evidence signing failed', error instanceof Error ? error.message : String(error))
    return { ...receipt, photos: [] }
  }
}
// Goods in the Dubai → Erbil loads (cargo_load_items) that belong to this
// customer's directory record only. Photos stay private in Storage and are
// signed on each request. Staff notes, the driver, carrier prices and other
// customers' lines are never returned. A failure here leaves the rest of the
// portal working, so the section simply stays empty.
const CARGO_LINE_LIMIT = 120
const CARGO_LINE_PHOTOS_PER_STAGE = 8
const CARGO_LINE_PHOTO_BUDGET = 320
const cargoPhotoPaths = (value: unknown) => (Array.isArray(value) ? value : [])
  .map((photo: any) => typeof photo === 'string' ? photo : String(photo?.path ?? ''))
  .filter((path: string) => path.startsWith('cargo/') && !path.includes('..'))
// The first screen keeps its bounded preview. A customer opens the full
// gallery on demand. Neither a storage path nor an owner id comes from the UI.
export async function cargoPhotoPage(service: any, customerId: string, itemId: string, skip: number) {
  const { data: line, error } = await service.from('cargo_load_items')
    .select('id,load_id,directory_customer_id,dubai_photos,erbil_photos')
    .eq('directory_customer_id', customerId).eq('id', itemId).maybeSingle()
  if (error) throw error
  if (!line || line.id !== itemId || line.directory_customer_id !== customerId) return null
  const gallery = ['dubai', 'erbil'].flatMap(stage => cargoPhotoPaths(line[stage + '_photos'])
    .map((path: string) => ({ path, stage })))
  const page = gallery.slice(skip, skip + 24)
  if (!page.length || page.some(p => !p.path.startsWith('cargo/' + line.load_id + '/'))) return null
  const [links, signed] = await Promise.all([
    service.rpc('cargo_photo_waybills_v1', { p_item_id: line.id }),
    service.storage.from(WAREHOUSE_RECEIPT_BUCKET).createSignedUrls(page.map(p => p.path), WAREHOUSE_RECEIPT_SIGNED_URL_TTL),
  ])
  if (links.error || signed.error) throw new Error('Photo gallery unavailable')
  const urls = new Map<string, string>()
  for (const p of signed.data || []) if (p?.path && typeof p.signedUrl === 'string' && /^https:\/\//i.test(p.signedUrl)) urls.set(p.path, p.signedUrl)
  return { total: gallery.length, skip, photos: page.map(({ path, stage }, n) => {
    const url = urls.get(path)
    if (!url) throw new Error('Photo gallery unavailable')
    const code = links.data?.[path]?.tracking
    return { url, stage, index: skip + n, tracking: typeof code === 'string' && /^[A-Z0-9][A-Z0-9._/-]{3,59}$/.test(code) ? code : null }
  }) }
}

// Account-wide, read-only. This action takes a filter, never a storage path,
// customer, parcel or load ID. Sign at most one page, not the entire account.
async function parcelGallery(req: Request, service: any, user: string, customer: string, data: Record<string,unknown>) {
  const { mode, find, skip } = data
  if (Object.keys(data).some(k => !['mode','find','skip'].includes(k)) ||
      typeof mode !== 'string' || !['all','pending','scanned','delivered','photos'].includes(mode) ||
      typeof find !== 'string' || !/^[A-Z0-9._/-]{0,60}$/.test(find) ||
      typeof skip !== 'number' || !Number.isSafeInteger(skip) || skip < 0 || skip > 1000000 || skip % 24)
    return json(req,{error:'invalid'},400)
  const unavailable = () => json(req,{error:'unavailable'},503)
  const { data: page, error } = await service.rpc('gc_customer_parcels_v1',{
    p_user:user, p_customer:customer, p_mode:mode, p_find:find, p_skip:skip,
  })
  if (error) return unavailable()
  if (!page) return json(req,{error:'unavailable'},409)
  const { all, pending, scanned, delivered, photos, matches, rows } = page
  if (![all,pending,scanned,delivered,photos,matches].every(v => Number.isSafeInteger(v) && v >= 0) ||
      pending + scanned + delivered !== all || matches > page[mode] || (!find && matches !== page[mode]) ||
      !Array.isArray(rows) || rows.length !== Math.max(0,Math.min(24,matches-skip))) return unavailable()
  const paths = new Set<string>()
  const validCode = (code: unknown) => typeof code === 'string' && /^[A-Z0-9][A-Z0-9._/-]{3,59}$/.test(code)
  for (const row of rows) {
    if (!row || !['pending','scanned','delivered','photo'].includes(row.state) ||
        !['all','photos'].includes(mode) && row.state !== mode ||
        (row.state === 'photo' ? mode !== 'photos' || row.kind !== null || row.tracking !== null && !validCode(row.tracking)
          : !['carrier','sticker'].includes(row.kind) || !validCode(row.tracking)) ||
        typeof row.load_code !== 'string' || typeof row.item_type !== 'string' ||
        !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(row.load_id)) return unavailable()
    if (row.path === null && mode !== 'photos' && row.stage === null) continue
    if (typeof row.path !== 'string' || !row.path.startsWith('cargo/' + row.load_id + '/') ||
        row.path.length > 512 || !/^cargo\/[a-zA-Z0-9_-]+([./][a-zA-Z0-9_-]+)+$/.test(row.path) ||
        !['origin','erbil'].includes(row.stage)) return unavailable()
    paths.add(row.path)
  }
  const urls = new Map<string,string>()
  if (paths.size) {
    try {
      const signed = await service.storage.from(WAREHOUSE_RECEIPT_BUCKET).createSignedUrls([...paths], 15 * 60)
      if (!signed.error) for (const file of signed.data || []) {
        if (paths.has(file?.path) && typeof file.signedUrl === 'string' && file.signedUrl.startsWith('https://'))
          urls.set(file.path,file.signedUrl)
      }
    } catch { /* Keep the verified numbers and give the customer a fresh read on retry. */ }
  }
  return json(req,{ok:true,customer,mode,find,skip,all,pending,scanned,delivered,photos,matches,
    rows:rows.map((r: Record<string,any>) => ({
      load:r.load_code, origin:r.origin, status:r.status, type:r.item_type, tracking:r.tracking, kind:r.kind,
      carton:r.carton, state:r.state, stamp:r.stamp, stage:r.stage, url:urls.get(r.path) ?? null,
    }))})
}

const moneyOrNull = (value: unknown) => {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  return Number.isFinite(number) ? number : null
}
// Read a bounded, stable window even when the REST row cap is smaller.
// Never accept one customer's missing or repeated rows as a complete list.
async function cargoWindow(query: () => any, limit: number, key = 'id') {
  const items: Record<string, any>[] = []
  const seen = new Set<string>()
  let expected: number | undefined
  for (;;) {
    const { data, count, error } = await query().order(key, {ascending:false}).range(items.length,limit - 1)
    if (error) throw error
    if (!Array.isArray(data) || !Number.isSafeInteger(count) || count < 0 ||
        (expected !== undefined && count !== expected)) throw new Error('Incomplete cargo page')
    expected = count
    for (const row of data) {
      if (!row?.[key] || seen.has(row[key])) throw new Error('Invalid cargo reference')
      seen.add(row[key])
      items.push(row)
    }
    const target = Math.min(count,limit)
    if (items.length === target) return { items, count }
    if (!data.length || items.length > target) throw new Error('Missing cargo page')
  }
}
export async function customerCargoLines(service: any, customerId: string, progress?: { total?: number, unavailable?: boolean }) {
  try {
    const {items, count} = await cargoWindow(() => service.from('cargo_load_items')
      .select('id,load_id,gc_code,item_type,boxes,pieces,dubai_weight_kg,weight_kg,cbm,billing_unit,rate_usd_per_kg,amount_usd,dubai_received_dates,dubai_photos,erbil_photos,delivery_photos,delivery_receiver,erbil_arrived_at,delivered_at,payment_status,created_at,updated_at', {count:'exact'})
      .eq('directory_customer_id', customerId)
      .order('created_at', {ascending: false}), CARGO_LINE_LIMIT)
    if (progress) progress.total = count
    if (!items.length) return []
    const loadIds = [...new Set(items.map((item) => String(item.load_id)))]
    let choicesAvailable = true
    const [{items: loads}, instructions] = await Promise.all([
      cargoWindow(() => service.from('cargo_loads')
        .select('id,load_code,status,origin,mode,billing_unit,fx_iqd_per_usd,opened_at,shipped_at,arrived_at,closed_at', {count:'exact'})
        .in('id', loadIds), loadIds.length),
      cargoWindow(() => service.from('gc_erbil_portal_release_v1').select('item_id,load_id,mode,carrier,tracking,transit,sent_at,finished_at,warehouse_ready', {count:'exact'})
        .eq('customer_id',customerId).in('item_id',items.map(item=>item.id)),items.length,'item_id')
        .catch(() => { choicesAvailable=false; return {items:[]} }),
    ])
    const selected = new Map<string,string>()
    const release = new Set<string>()
    const ownLoads = new Map(items.map(item=>[String(item.id),String(item.load_id)]))
    const local = new Map<string,Record<string,unknown>>()
    for (const entry of instructions.items) {
      if (!entry.item_id || !entry.load_id || ownLoads.get(String(entry.item_id))!==String(entry.load_id)) continue
      if (entry.warehouse_ready===true && !entry.transit && ['pickup','forward'].includes(entry.mode)) release.add(entry.item_id)
      if (['forward','pickup','hold'].includes(entry.mode)) selected.set(entry.item_id,entry.mode)
      if (['carrier','returned','delivered'].includes(entry.transit)) {
        local.set(entry.item_id,{state:entry.transit,carrier:entry.carrier,tracking:entry.tracking,
          sent:entry.sent_at,finished:entry.finished_at})
      }
    }
    if (progress && loads.length !== loadIds.length) progress.unavailable = true
    const loadById = new Map<string, Record<string, any>>((loads || []).map((load: Record<string, any>) => [String(load.id), load]))
    // Same snapshot and target as Erbil receiving. Read only this customer's
    // counts, never another customer's cargo, barcodes or operator details.
    const receipts = new Map<string, Record<string, any>>()
    try {
      const {items: totals} = await cargoWindow(() => service.from('gc_erbil_receipt_lines')
        .select('id,load_id,expected,registered,scanned,delivered,physical_boxes,packed_parcels,packed_cartons,shared,shared_scanned,shared_delivered', {count:'exact'})
        .eq('directory_customer_id', customerId)
        .in('id', items.map((item) => String(item.id))), items.length)
      for (const row of totals || []) receipts.set(String(row.id),row)
    } catch (parcelFailure) {
      console.warn('[customer-self] cargo cartons unavailable', String((parcelFailure as any)?.message ?? parcelFailure))
    }
    // Newest photos first, a few per stage, within one signing budget.
    let budget = CARGO_LINE_PHOTO_BUDGET
    const take = (value: unknown) => {
      const all = cargoPhotoPaths(value)
      const count = Math.min(CARGO_LINE_PHOTOS_PER_STAGE, budget, all.length)
      // slice(-0) would return every path, so an exhausted budget takes none.
      const chosen = count > 0 ? all.slice(all.length - count).reverse() : []
      budget -= chosen.length
      return {chosen, total: all.length}
    }
    const picked = items.map((item) => ({dubai: take(item.dubai_photos), erbil: take(item.erbil_photos), delivery: take(item.delivery_photos)}))
    const paths = picked.flatMap((entry) => [...entry.dubai.chosen, ...entry.erbil.chosen, ...entry.delivery.chosen])
    const signed = new Map<string, string>()
    if (paths.length) {
      try {
        const {data, error: signError} = await service.storage.from(WAREHOUSE_RECEIPT_BUCKET).createSignedUrls(paths, WAREHOUSE_RECEIPT_SIGNED_URL_TTL)
        if (signError) throw signError
        for (const entry of data || []) if (entry?.path && typeof entry?.signedUrl === 'string' && /^https?:\/\//i.test(entry.signedUrl)) signed.set(entry.path, entry.signedUrl)
      } catch (signFailure) {
        console.warn('[customer-self] cargo photo signing failed', String((signFailure as any)?.message ?? signFailure))
      }
    }
    return items.flatMap((item, index) => {
      const load = loadById.get(String(item.load_id))
      if (!load) return []
      const weight = moneyOrNull(item.weight_kg)
      const cbmRaw = Number(item.cbm)
      const cbm = item.cbm === null || item.cbm === undefined || !Number.isFinite(cbmRaw) ? null : Math.round(cbmRaw * 1000) / 1000
      // Sea loads are billed per CBM, every other load per kg. Rows from before routes are Dubai land loads.
      const unit = String(item.billing_unit || load.billing_unit || 'kg') === 'cbm' ? 'cbm' : 'kg'
      const quantity = unit === 'cbm' ? cbm : weight
      const rate = moneyOrNull(item.rate_usd_per_kg)
      const priced = quantity !== null && quantity > 0 && rate !== null && rate > 0
      const amount = priced ? (moneyOrNull(item.amount_usd) ?? Math.round(quantity * rate * 100) / 100) : null
      const fx = moneyOrNull(load.fx_iqd_per_usd) ?? 1680
      const summary = receipts.get(String(item.id))
      const receipt = summary && summary.load_id === item.load_id ? summary : null
      const inErbil = Number(receipt?.scanned || 0)
      const expected = Number(receipt?.expected ?? item.boxes ?? 0)
      const stage = item.delivered_at ? 'delivered'
        : item.erbil_arrived_at || inErbil > 0 ? 'erbil'
        : ['shipped', 'arrived', 'closed'].includes(String(load.status)) ? 'shipped'
        : 'dubai'
      const urls = (chosen: string[]) => chosen.map((path) => signed.get(path)).filter((url): url is string => Boolean(url))
      return [{
        id: item.id,
        load_id: String(item.load_id),
        load_code: load.load_code,
        load_status: load.status,
        origin: ['dubai', 'china', 'usa'].includes(String(load.origin)) ? String(load.origin) : 'dubai',
        mode: ['land', 'air', 'sea'].includes(String(load.mode)) ? String(load.mode) : 'land',
        billing_unit: unit,
        stage,
        ...(local.has(item.id) ? {local_delivery:local.get(item.id)} : {}),
        // Reconcile the current whole-batch decision with this same customer's
        // visible receipt. Never infer readiness from weight or a clamped count.
        ...(stage==='erbil' && !choicesAvailable ? {erbil_instruction_unavailable:true} : {}),
        ...(stage==='erbil' ? {warehouse_ready:load.status==='arrived' && !!item.erbil_arrived_at &&
          release.has(item.id) && expected>0 && inErbil===expected && Number(receipt?.registered)===expected} : {}),
        ...(stage==='erbil' && selected.has(item.id) ? { erbil_choice: selected.get(item.id) } : {}),
        gc_code: item.gc_code || null,
        item_type: item.item_type,
        boxes: Number(receipt?.physical_boxes ?? item.boxes ?? 0),
        ...(receipt?.packed_parcels ? { packed_parcels: Number(receipt.packed_parcels), packed_cartons: Number(receipt.packed_cartons),
          shared_cartons: Number(receipt.shared || 0), shared_scanned: Number(receipt.shared_scanned || 0), shared_delivered: Number(receipt.shared_delivered || 0) } : {}),
        pieces: Number(item.pieces || 0),
        dubai_weight_kg: moneyOrNull(item.dubai_weight_kg),
        weight_kg: weight,
        cbm,
        rate_usd_per_kg: priced ? rate : null,
        amount_usd: amount,
        amount_iqd: amount === null ? null : Math.round(amount * fx),
        fx_iqd_per_usd: amount === null ? null : fx,
        payment_status: item.payment_status || 'unpaid',
        dubai_received_dates: Array.isArray(item.dubai_received_dates) ? item.dubai_received_dates : [],
        shipped_at: load.shipped_at || null,
        erbil_arrived_at: item.erbil_arrived_at || null,
        delivered_at: item.delivered_at || null,
        dubai_photos: urls(picked[index].dubai.chosen),
        erbil_photos: urls(picked[index].erbil.chosen),
        dubai_photo_count: picked[index].dubai.total,
        erbil_photo_count: picked[index].erbil.total,
        delivery_photos: urls(picked[index].delivery.chosen),
        delivery_photo_count: picked[index].delivery.total,
        delivery_receiver: item.delivered_at ? (item.delivery_receiver || null) : null,
        cartons: {expected, labelled: Number(receipt?.registered || 0), in_erbil: Math.min(inErbil, expected),
          delivered: Number(receipt?.delivered || 0), available: Boolean(receipt)},
        created_at: item.created_at || null,
        updated_at: item.updated_at || null,
      }]
    })
  } catch (failure) {
    if (progress) progress.unavailable = true
    console.warn('[customer-self] cargo lines unavailable', String((failure as any)?.message ?? failure))
    return []
  }
}
// Optional, private and derived from current receipts. An unavailable notice
// must never prevent a customer seeing their goods or starting a request.
export async function customerErbilNotice(service: any, user: string, customer: string,
  lines: Record<string, any>[], inApp: boolean) {
  if (!inApp || !lines.some(row=>row.stage==='erbil' && row.erbil_choice==='hold') ||
    !lines.some(row=>row.stage==='erbil' && !row.erbil_choice)) return null
  try {
    const {data:n,error}=await service.rpc('gc_erbil_notice_v1',{p_user:user,p_customer:customer})
    if (error || !n || !['loads','parcels'].includes(n.unit) || !/^[a-f0-9]{64}$/.test(n.token) ||
      !Number.isSafeInteger(n.held) || n.held<1 || !Number.isSafeInteger(n.new) || n.new<1 ||
      !lines.some(row=>row.id===n.item && row.stage==='erbil' && !row.erbil_choice)) return null
    return {item:n.item,unit:n.unit,held:n.held,new:n.new,token:n.token}
  } catch { return null }
}
// What the customer owes for cargo and the payments they made (voided
// payments are left out). A confirmed empty account has no balance row.
export async function customerCargoAccount(service: any, customerId: string) {
  // Null is a confirmed empty account. A failed read has a separate status
  // so the customer can still see shipments without a misleading zero.
  const recentLimit = 60
  try {
    const [balance, payments] = await Promise.all([
      service.from('cargo_customer_balances').select('lines,unpriced_lines,billed_usd,paid_usd,payments,due_usd,last_payment_on').eq('customer_key', customerId).maybeSingle(),
      cargoWindow(() => service.from('cargo_payments').select('id,load_id,currency,amount,amount_usd,method,received_on,voided_at', {count:'exact'})
        .eq('customer_key', customerId).is('voided_at', null)
        .order('received_on', {ascending: false}).order('created_at', {ascending: false}), recentLimit),
    ])
    if (balance.error) throw balance.error
    const rows = payments.items
    if (!balance.data && !rows.length) return null
    // The customer ID comes from the verified session and directory lookup.
    // A missing balance with receipts may be an advance before the first load.
    const b = balance.data || (await receiptCredits(service,[],customerId))[0]
    const totals = [b?.billed_usd, b?.paid_usd, b?.due_usd].map(moneyOrNull)
    const [lines, unpriced, count] = [b?.lines, b?.unpriced_lines, b?.payments].map(moneyOrNull)
    if (!b || totals.includes(null) || lines === null || unpriced === null || count === null ||
        ![lines, unpriced, count].every(n => Number.isSafeInteger(n) && n >= 0) || unpriced > lines ||
        payments.count !== count || rows.some(r=>r.voided_at) ||
        rows.some(r => !r.id || moneyOrNull(r.amount) === null || moneyOrNull(r.amount_usd) === null)) {
      throw new Error('Incomplete cargo balance or receipts')
    }
    const loadIds = [...new Set(rows.map((payment) => payment.load_id).filter(Boolean).map(String))]
    const codes = new Map<string, string>()
    if (loadIds.length) {
      const {items: loads} = await cargoWindow(() => service.from('cargo_loads').select('id,load_code', {count:'exact'})
        .in('id', loadIds), loadIds.length)
      if (loads.length !== loadIds.length || loads.some(l=>!l.load_code)) throw new Error('Missing payment load')
      for (const load of loads || []) codes.set(String(load.id), String(load.load_code))
    }
    return {
      lines, unpriced_lines: unpriced, payment_count: count,
      billed_usd: totals[0], paid_usd: totals[1], due_usd: totals[2],
      last_payment_on: b.last_payment_on || null,
      payments: rows.map((payment) => ({
        id: payment.id,
        currency: payment.currency === 'IQD' ? 'IQD' : 'USD',
        amount: moneyOrNull(payment.amount),
        amount_usd: moneyOrNull(payment.amount_usd),
        method: ['cash', 'transfer', 'card', 'other'].includes(String(payment.method)) ? String(payment.method) : 'other',
        received_on: payment.received_on || null,
        load_code: payment.load_id ? (codes.get(String(payment.load_id)) || null) : null,
      })),
    }
  } catch (failure) {
    console.warn('[customer-self] cargo account unavailable', String((failure as any)?.message ?? failure))
    return undefined
  }
}
// Pre-alerts: courier tracking numbers (SHEIN, Amazon, J&T ...) the customer
// registers before the parcels reach the warehouse, so a scan of the barcode
// alone finds the owner. The database decides each number's fate
// (cargo_prealert_add); a number someone else holds only reads "taken".
export const PREALERT_ORIGINS = ['dubai', 'china', 'usa']
export const PREALERT_MAX_PER_REQUEST = 50
const PREALERT_RESULTS = new Set(['added', 'exists', 'received', 'taken', 'invalid'])
// Arabic-Indic and Persian digits (٣٧٠, ۳۷۰) from Kurdish keyboards become 0-9,
// and the invisible direction marks that come with text copied from chat apps
// are dropped. Checked by code point, so no escapes are needed in the source.
const isInvisible = (code: number) => (code >= 0x200B && code <= 0x200F) || (code >= 0x202A && code <= 0x202E)
  || (code >= 0x2060 && code <= 0x2069) || code === 0xFEFF
const isEasternDigit = (code: number) => (code >= 0x0660 && code <= 0x0669) || (code >= 0x06F0 && code <= 0x06F9)
export function prealertTracking(value: unknown) {
  if (typeof value !== 'string') return ''
  let out = ''
  for (const ch of value.slice(0, 200).normalize('NFKC')) {
    const code = ch.codePointAt(0) ?? 0
    if (isInvisible(code) || /\s/.test(ch)) continue
    out += isEasternDigit(code) ? String(code & 0xF) : ch
  }
  return out.toUpperCase().slice(0, 80)
}
// Free text on one line: control characters and direction overrides become spaces.
export function prealertNote(value: unknown) {
  if (typeof value !== 'string') return ''
  const line = Array.from(value.slice(0, 400), (ch) => {
    const code = ch.codePointAt(0) ?? 0
    return code < 32 || code === 127 || isInvisible(code) ? ' ' : ch
  }).join('')
  return line.replace(/\s+/g, ' ').trim().slice(0, 200)
}
// One number per line (or separated by commas), or an array; repeats dropped.
export function prealertNumbers(value: unknown) {
  const raw = Array.isArray(value) ? value.slice(0, 500) : typeof value === 'string' ? value.slice(0, 40000).split(/[\r\n,;،]+/) : []
  return [...new Set(raw.map(prealertTracking).filter(Boolean))]
}
const PREALERT_SELECT = 'id,tracking_number,origin,description,expected_boxes,status,load_id,item_id,received_at,created_at,created_by_staff'
export async function customerPrealerts(service: any, customerId: string) {
  try {
    const [waiting, received] = await Promise.all([
      service.from('cargo_prealerts').select(PREALERT_SELECT).eq('directory_customer_id', customerId).eq('status', 'waiting')
        .order('created_at', {ascending: false}).limit(300),
      service.from('cargo_prealerts').select(PREALERT_SELECT).eq('directory_customer_id', customerId).eq('status', 'received')
        .order('received_at', {ascending: false}).limit(100),
    ])
    if (waiting.error) throw waiting.error
    if (received.error) throw received.error
    const rows: Record<string, any>[] = [...(waiting.data || []), ...(received.data || [])]
    const loadIds = [...new Set(rows.map((row) => row.load_id).filter(Boolean).map(String))]
    const loads = new Map<string, Record<string, any>>()
    if (loadIds.length) {
      const {data, error} = await service.from('cargo_loads').select('id,load_code,status').in('id', loadIds)
      if (error) throw error
      for (const load of data || []) loads.set(String(load.id), load)
    }
    return rows.map((row) => {
      const isReceived = row.status === 'received'
      const load = isReceived && row.load_id ? loads.get(String(row.load_id)) : null
      return {
        id: row.id,
        tracking_number: String(row.tracking_number),
        origin: PREALERT_ORIGINS.includes(String(row.origin)) ? String(row.origin) : 'dubai',
        description: row.description || null,
        expected_boxes: row.expected_boxes ?? null,
        status: isReceived ? 'received' : 'waiting',
        received_at: isReceived ? (row.received_at || null) : null,
        load_code: load ? String(load.load_code) : null,
        load_status: load ? String(load.status) : null,
        item_id: isReceived ? (row.item_id || null) : null,
        added_by: row.created_by_staff ? 'staff' : 'customer',
        created_at: row.created_at || null,
      }
    })
  } catch (failure) {
    console.warn('[customer-self] pre-alerts unavailable', String((failure as any)?.message ?? failure))
    return []
  }
}
const PREALERT_ERRORS: [RegExp, number, string, string][] = [
  [/cargo_prealert_limit/, 409, 'prealert_limit', 'زۆرترین ژمارەی چاوەڕوانکراوت هەیە (300). با هەندێکیان بگەن یان هەڵیانبوەشێنەوە.'],
  [/cargo_prealert_count/, 400, 'prealert_count', `لە یەک جاردا 1 تا ${PREALERT_MAX_PER_REQUEST} ژمارەی تراکینگ بنووسە.`],
  [/cargo_prealert_origin/, 400, 'prealert_origin', 'شوێنی ناردن دروست نییە.'],
  [/cargo_prealert_customer/, 403, 'prealert_customer', 'هەژمارەکەت چالاک نییە.'],
]
const CARGO_PHOTO_MAX_BYTES = 10 * 1024 * 1024
const CARGO_PHOTO_MIMES_BY_EXTENSION: Record<string, string[]> = {
  jpg: ['image/jpeg', 'image/jpg', 'image/pjpeg'],
  jpeg: ['image/jpeg', 'image/jpg', 'image/pjpeg'],
  png: ['image/png'],
  webp: ['image/webp'],
  avif: ['image/avif'],
  gif: ['image/gif'],
  heic: ['image/heic', 'image/heif'],
  heif: ['image/heif', 'image/heic'],
}

// The initial dashboard and subsequent inbox pages share the same checks.
// Look up older receipt evidence by its owner as well as its ID. The general
// Receipts section is separately limited to its 50 most recent records.
type NoticeRow = Record<string, any>
type InboxOwner = {id:string}
const inboxUuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/
const inboxFilters = ['all','unread','cargo']

async function prepareReceipts(service: any, customer: InboxOwner, receiptRows: NoticeRow[]) {
  // Receipts and their carton manifest are scoped to the authenticated customer's
  // directory record. Do not return a carton merely because it shares a shipment ID.
  const receiptIds = receiptRows.map((receipt: Record<string, any>) => String(receipt.id)).filter(Boolean)
  let receiptCartons: Record<string, any>[] = []
  if (receiptIds.length) {
    const cartonResult = await service.from('warehouse_receipt_cartons')
      .select('receipt_id,gc_code,carton_index,carton_total,carton_code,warehouse_location,received_at,status')
      .in('receipt_id', receiptIds)
      .eq('customer_directory_id', customer.id)
      .order('carton_index', {ascending:true})
    if (cartonResult.error) throw cartonResult.error
    receiptCartons = cartonResult.data || []
  }
  const cartonsByReceipt = new Map<string, Record<string, any>[]>()
  for (const carton of receiptCartons) {
    const key = String(carton.receipt_id)
    const items = cartonsByReceipt.get(key) || []
    items.push(carton)
    cartonsByReceipt.set(key, items)
  }
  // The photo helper signs private object paths before the response reaches the browser.
  return await Promise.all(receiptRows.map((receipt: Record<string, any>) =>
    secureWarehouseReceiptPhotos(service, {
      ...receipt,
      cartons: cartonsByReceipt.get(String(receipt.id)) || [],
    })
  ))
}

async function decorateInbox(service: any, customer: InboxOwner, items: NoticeRow[], known: NoticeRow[]) {
  const prefix = 'warehouse_received:'
  const previous = new Set(known.map(row => row.id))
  const missing = [...new Set(items.map(row => String(row.event_key || ''))
    .filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length))
    .filter(id => inboxUuid.test(id) && !previous.has(id)))]
  const customerReceipts = [...known]
  if (missing.length) {
    const rows = await service.from('warehouse_receipts')
      .select('id,batch_code,warehouse,source_warehouse,location,gc_code,gc_code_detected,photos,received_at,carton_count,weight_actual')
      .eq('directory_customer_id', customer.id).in('id',missing)
    if (rows.error || !Array.isArray(rows.data)) throw new Error('Receipt lookup failed')
    customerReceipts.push(...await prepareReceipts(service, customer, rows.data))
  }
  // Join each warehouse-received notification to the authenticated owner's receipt evidence.
  // Photos are signed on this request and remain private in Storage; raw bucket paths are never returned.
  const receiptsById = new Map<string, Record<string, any>>()
  for (const receipt of customerReceipts) receiptsById.set(String(receipt.id), receipt)
  const customerNotifications = items.flatMap((notification: Record<string, any>) => {
    const eventKey = String(notification.event_key || '')
    if (!eventKey.startsWith(prefix)) return [notification]

    // Only surface receipt alerts when the authenticated customer's own receipt
    // confirms that the goods were received at Dubai/UAE. Historical rows remain
    // in the database; this is a customer-feed filter, not a destructive cleanup.
    const receipt = receiptsById.get(eventKey.slice(prefix.length))
    if (!receipt) return []
    const location = String(receipt.location || receipt.source_warehouse || receipt.warehouse || '')
    const normalizedLocation = location.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ')
    const isDubai = /^(dubai|uae|united arab emirates|دوبەی|دوبی)$/.test(normalizedLocation)
    if (!isDubai) return []

    const metadata = receipt.label_metadata && typeof receipt.label_metadata === 'object' ? receipt.label_metadata : {}
    const cartons = Array.isArray(receipt.cartons) ? receipt.cartons : []
    const cartonCount = Math.max(1, Number(receipt.carton_count ?? metadata.total_packages ?? cartons.length ?? 1) || 1)
    const weight = Number(receipt.weight_actual ?? metadata.gross_weight_kg ?? 0) || 0
    const photos = Array.isArray(receipt.photos) ? receipt.photos.filter((url: unknown) => typeof url === 'string' && /^https?:\/\//i.test(url)) : []
    const gcCode = String(receipt.gc_code_detected || receipt.gc_code || 'GC-—').normalize('NFKC').trim().toUpperCase()
    const cartonCodes = cartons.map((carton: Record<string, any>) => String(carton.carton_code || '')).filter(Boolean)
    const cartonLine = cartonCodes.length
      ? `کۆدی کارتۆنەکان: ${cartonCodes.slice(0, 15).join(', ')}${cartonCodes.length > 15 ? ` و ${cartonCodes.length - 15} دانەی تر` : ''}`
      : 'کۆدی تاکەکارتۆن: بەردەست نییە'
    const receivedAt = receipt.received_at || new Date().toISOString()
    const localTime = erbilTime(new Date(receivedAt))
    const batchCode = String(receipt.batch_code || '—')
    const existingBody = String(notification.body || '').trim()
    const hasDetailedBody = existingBody.includes(`GC: ${gcCode}`) && existingBody.includes('Batch:')
    const detailedBody = [
      `GC: ${gcCode}`,
      `کۆگا: ${location}`,
      `کارتۆن: ${cartonCount}`,
      cartonLine,
      `کێش: ${weight > 0 ? `${weight} kg` : 'تۆمارنەکراوە'}`,
      `بەروار و کات (هەولێر): ${localTime}`,
      `ژمارەی وێنەکان: ${photos.length}`,
      `Batch: ${batchCode}`,
    ].join('\\n')

    return [{
      ...notification,
      title: 'کاڵاکەت لە کۆگای دوبەی وەرگیرا',
      body: hasDetailedBody ? existingBody : detailedBody,
      action_url: '/#shipmentsSection',
      receipt_id: String(receipt.id),
      receipt_location: location,
      receipt_gc_code: gcCode,
      receipt_batch_code: batchCode,
      receipt_received_at: String(receivedAt),
      receipt_photos: photos,
      receipt_photo_count: photos.length,
    }]
  })
  if (customerNotifications.length !== items.length) throw new Error('Receipt changed')
  return customerNotifications
}

async function inboxRequest(service: any, user: string, customer: InboxOwner,
  filter = 'all', before: string | null = null, ids: string[] | null = null) {
  try {
    const {data,error} = await service.rpc('gc_customer_inbox_v1', {
      p_user:user, p_customer:customer.id, p_filter:filter, p_before:before, p_mark:ids
    })
    if (error) {
      const status = error.message==='gc_forbidden' ? 403 : error.message==='gc_conflict' ? 409 : error.message==='gc_invalid' ? 400 : 503
      return {status,data:null}
    }
    return {status:200,data}
  } catch {
    return {status:503,data:null}
  }
}

async function inboxPage(service: any, customer: InboxOwner, page: any,
  filter = 'all', before: string | null = null, known: NoticeRow[] = []) {
  const rows: NoticeRow[] = page?.items
  if (!Array.isArray(rows) || rows.length>30 || rows.some(r=>typeof r?.id!=='string'||!inboxUuid.test(r.id)) ||
      new Set(rows.map(r=>r.id)).size!==rows.length || typeof page.more!=='boolean' || (page.more && rows.length!==30) ||
      ![page.total,page.unread,page.cargo].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=page.total) ||
      rows.length>page.total || (filter==='unread' && rows.some(r=>r.read_at))) return null
  try {
    const notifications = await decorateInbox(service,customer,rows,known)
    return {notifications,inbox:{customer:customer.id,filter,before,total:page.total,unread:page.unread,
      cargo:page.cargo,next:page.more ? rows[rows.length-1].id : null}}
  } catch {
    return null
  }
}

async function handleInbox(req: Request, service: any, user: string, customer: InboxOwner,
  action: string, data: Record<string, unknown>) {
  const invalid = () => json(req,{error:'invalid'},400)
  const unavailable = () => json(req,{error:'unavailable'},503)
  const legacy = action==='mark_notification_read'
  // Older clients submit a single ID and no customer. New clients also send
  // their current directory ID as a stale-page guard, never as authority.
  if (!legacy && data.customer!==customer.id) return json(req,{error:'conflict'},409)
  const listing = action==='notification_page'
  const keys = legacy ? ['id'] : listing ? ['customer','filter','before'] : ['customer','ids']
  if (Object.keys(data).some(k=>!keys.includes(k))) return invalid()
  const filter = listing ? data.filter : 'all'
  const before = listing ? data.before : null
  const ids = legacy ? [data.id] : data.ids
  if (typeof filter!=='string'||!inboxFilters.includes(filter) ||
      (before!==null && (typeof before!=='string'||!inboxUuid.test(before)))) return invalid()
  if (!listing && (!Array.isArray(ids)||!ids.length||ids.length>30||new Set(ids).size!==ids.length ||
      ids.some(id=>typeof id!=='string'||!inboxUuid.test(id)))) return invalid()

  const response = await inboxRequest(service,user,customer,filter,before,listing?null:ids as string[])
  if (response.status!==200) return json(req,{error:response.status===409?'conflict':response.status===403?'forbidden':
    response.status===400?'invalid':'unavailable'},response.status)
  if (listing) {
    const page = await inboxPage(service,customer,response.data,filter,before)
    return page ? json(req,{ok:true,...page}) : unavailable()
  }
  const saved = response.data
  if (!Array.isArray(ids)||!Array.isArray(saved?.ids)||ids.length!==saved.ids.length ||
      !ids.every((id,i)=>id===saved.ids[i]) || !Number.isFinite(Date.parse(saved.at))) return unavailable()
  return json(req,{ok:true,customer:customer.id,ids:saved.ids,at:saved.at})
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', {headers: cors(req)})
  if (!['GET', 'POST'].includes(req.method)) return json(req, {error: 'Method not allowed'}, 405)
  const authorization = req.headers.get('authorization') || ''
  if (!authorization.toLowerCase().startsWith('bearer ')) return json(req, {error: 'Unauthorized'}, 401)

  try {
    const url = env('SUPABASE_URL')
    const anonKey = env('SUPABASE_ANON_KEY')
    const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY')
    const authClient = createClient(url, anonKey, {auth: {persistSession: false, autoRefreshToken: false, detectSessionInUrl: false}, global: {headers: {Authorization: authorization}}})
    const {data: userData, error: userError} = await authClient.auth.getUser()
    const user = userData.user
    if (userError || !user) return json(req, {error: 'Unauthorized'}, 401)

    const service = createClient(url, serviceKey, {auth: {persistSession: false, autoRefreshToken: false, detectSessionInUrl: false}})
    let body: Record<string, unknown> = {}
    if (req.method === 'POST') {
      try { body = await req.json() } catch { return json(req, {error: 'Invalid JSON body.'}, 400) }
    }
    const action = text(body.action, 60)
    const data = (body.data && typeof body.data === 'object') ? body.data as Record<string, unknown> : {}

    if (req.method === 'POST' && action === 'claim_account') {
      // A GC code and a phone number alone do not prove ownership of an account.
      // Keep legacy client compatibility, but require staff-verified provisioning.
      return json(req, {
        error: 'For account safety, self-service linking is disabled. Please contact Globall Cloud staff to verify your identity and link your customer account securely.'
      }, 403)
    }

    const {data: customer, error: customerError} = await service
      .from('customer_directory')
      .select('id,code,gc_code,name,email,phone,phone2,whatsapp_phone,whatsapp_group_name,purchase_first_name,purchase_last_name,preferred_language,auth_user_id,is_active')
      .eq('auth_user_id', user.id)
      .maybeSingle()
    if (customerError) throw customerError
    if (!customer || customer.is_active !== true) return json(req, {error: 'Customer account is not active.'}, 403)

    if (req.method === 'POST') {
      // The request body was parsed once above; reusing it avoids consuming the stream twice.

      if (action === 'delivery_preferences') {
        // Treat customer as a navigation guard only. The directory and session
        // supply both identities, including on stale or relinked devices.
        if (data.customer !== customer.id) return json(req,{error:'conflict'},409)
        const value=data.value
        if (Object.keys(data).some(k=>!['customer','value'].includes(k)) || (value!==null &&
          (!value || typeof value!=='object' || Array.isArray(value) || JSON.stringify(value).length>1800)))
          return json(req,{error:'invalid'},400)
        const {data:preferences,error}=await service.rpc('gc_delivery_preferences_v1',{
          p_customer:customer.id,p_user:user.id,p_value:value
        })
        if (error || !preferences) {
          if (error?.message==='gc_invalid') return json(req,{error:'invalid'},400)
          if (error?.message==='gc_forbidden') return json(req,{error:'forbidden'},403)
          if (error?.message==='gc_conflict') return json(req,{error:'conflict'},409)
          return json(req,{error:'unavailable'},503)
        }
        return json(req,{ok:true,preferences})
      }

      if (action === 'erbil_choice' || action === 'erbil_request') {
        const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
        const save = action === 'erbil_request'
        if (typeof data.item !== 'string' || !uuid.test(data.item) ||
          (save && (typeof data.key !== 'string' || !uuid.test(data.key) || !data.value ||
            typeof data.value !== 'object' || Array.isArray(data.value) ||
            (data.value as Record<string,unknown>).confirmed !== true || JSON.stringify(data.value).length > 4000)))
          return json(req,{error:'invalid'},400)
        const {data: choice,error} = await service.rpc('gc_erbil_choice_v2',{
          p_user:user.id,p_customer:customer.id,p_actor:null,p_item:data.item,p_key:save?data.key:null,
          p_value:save ? {...(data.value as Record<string,unknown>),source:'portal'} : null,
        })
        if (error) {
          if (error.message==='gc_invalid') return json(req,{error:'invalid'},400)
          if (error.message==='gc_rate_limit') return json(req,{error:'rate_limit'},429)
          if (error.message==='gc_forbidden') return json(req,{error:'forbidden'},403)
          if (error.message==='gc_conflict'||error.code==='23505') return json(req,{error:'conflict'},409)
          return json(req,{error:'unavailable'},503)
        }
        if (!choice) return json(req,{error:'unavailable'},503)
        return json(req,{ok:true,...choice})
      }

      if (action === 'parcel_gallery') return await parcelGallery(req, service, user.id, customer.id, data)

      if (['parcel_journey','receipt_code','receipt_cancel','cargo_photos'].includes(action)) {
        const item = typeof data.item === 'string' ? data.item : ''
        const skip = data.skip ?? 0
        if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(item) ||
            typeof skip !== 'number' || !Number.isSafeInteger(skip) || skip < 0 || skip > 1000000)
          return json(req,{error:'Invalid line.'},400)
        // Never accept an account ID, GC code, phone or user ID from this request.
        if (action === 'cargo_photos') {
          const gallery = await cargoPhotoPage(service, customer.id, item, skip)
          if (!gallery) return json(req, {error:'Unavailable line.', code:'line_unavailable'}, 409)
          return json(req, {ok:true, gallery})
        }
        const scope = { p_user:user.id, p_customer:customer.id, p_item:item }
        const reading = action === 'parcel_journey'
        const {data: value,error} = reading
          ? await service.rpc('gc_customer_journey_v1', {...scope,p_skip:skip})
          : await service.rpc('gc_receipt_request_v1', {...scope,p_issue:action === 'receipt_code'})
        if (error) return json(req,{error:'Temporarily unavailable.'},503)
        if (!value) return json(req,{error:'Unavailable line.',code:'line_unavailable'},409)
        if (value.limited) return json(req,{error:'Try again later.',code:'receipt_limit'},429)
        if (reading) return json(req,{ok:true,journey:value})
        if (action === 'receipt_cancel') return json(req,{ok:true,cancelled:true})
        if (typeof value.pin !== 'string'||!/^[0-9]{8}$/.test(value.pin)) return json(req,{error:'Temporarily unavailable.'},503)
        return json(req,{ok:true,pin:value.pin,expires_at:value.expires_at,lifetime:value.lifetime})
      }

      if (action === 'update_profile') {
        const name = text(data.full_name, 160)
        const typedPhone = text(data.phone, 40)
        const email = ownAddress(text(data.email, 180))
        const language = text(data.language, 8)
        if (name.length < 2) return json(req, {error: 'Full name is required.'}, 400)
        if (language && !['ckb', 'ar', 'en'].includes(language)) return json(req, {error: 'Unsupported language.'}, 400)
        const change: Record<string, unknown> = {name, preferred_language: language || customer.preferred_language || 'ckb', updated_at: new Date().toISOString()}
        // What the page showed and the customer left alone stays as it is, also an old number that is not complete.
        if (typedPhone !== String(customer.phone || customer.phone2 || user.phone || '')) {
          const phone = importPhone(typedPhone)
          if (typedPhone && !phone) return json(req, {error: 'ژمارەی مۆبایلەکە تەواو نییە. بۆ نموونە: 0750 123 4567', code: 'profile_phone'}, 400)
          change.phone = phone
        }
        const signInAddress = ownAddress(user.email)
        if (email !== (ownAddress(customer.email) || signInAddress)) {
          if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json(req, {error: 'ئیمەیڵەکە تەواو نییە. بۆ نموونە: name@example.com', code: 'profile_email'}, 400)
          change.email = email || null
        }
        // Who signs in with an own address confirms a new one by mail. With a GC code the address is only for contact.
        const confirmAddress = Boolean(signInAddress && email && email !== signInAddress)
        if (confirmAddress) {
          const refused = await changeOwnLogin(url, anonKey, authorization, {email})
          if (refused) {
            console.error('customer-self address refused', refused.status, refused.code)
            return json(req, {error: 'ئەم ئیمەیڵە وەرنەگیرا. ئیمەیڵێکی تر بنووسە.', code: 'profile_email'}, 400)
          }
        }
        const {data: updatedCustomer, error: customerUpdateError} = await service
          .from('customer_directory')
          .update(change)
          .eq('id', customer.id)
          .select('id,code,gc_code,name,email,phone,preferred_language')
          .single()
        if (customerUpdateError) throw customerUpdateError
        // The login keeps a copy of the name and the language. The directory is what counts.
        const {error: copyError} = await service.auth.admin.updateUserById(user.id, {user_metadata: {full_name: name, preferred_language: change.preferred_language}})
        if (copyError) console.error('customer-self login copy failed', copyError.message)
        return json(req, {ok: true, profile: updatedCustomer, email_confirmation_required: confirmAddress})
      }

      if (action === 'update_notification_preferences') {
        const allowed = (value: unknown) => value === true
        const quietStart = text(data.quiet_hours_start, 8) || null
        const quietEnd = text(data.quiet_hours_end, 8) || null
        const {data:preferences, error} = await service.from('customer_notification_preferences').upsert({
          customer_user_id: user.id,
          email_enabled: allowed(data.email_enabled),
          whatsapp_enabled: allowed(data.whatsapp_enabled),
          sms_enabled: allowed(data.sms_enabled),
          in_app_enabled: data.in_app_enabled === undefined ? true : allowed(data.in_app_enabled),
          quiet_hours_start: quietStart,
          quiet_hours_end: quietEnd,
          updated_at: new Date().toISOString(),
        }, {onConflict:'customer_user_id'}).select('*').single()
        if (error) throw error
        return json(req, {ok: true, preferences})
      }

      if (action==='notification_page' || action==='mark_notifications_read' || action==='mark_notification_read') {
        return await handleInbox(req,service,user.id,customer,action,data)
      }

      if (action === 'accept_quote') {
        const quoteId = text(data.id, 100)
        if (!quoteId) return json(req, {error: 'Quote id is required.'}, 400)
        const {error} = await service.rpc('accept_quote_request', {p_customer_id: user.id, p_quote_id: quoteId})
        if (error) throw error
        return json(req, {ok: true})
      }

      if (action === 'chat_send') {
        const bodyText = text(data.body, 4000)
        if (!bodyText) return json(req, {error: 'Message body is required.'}, 400)
        let threadId = text(data.thread_id, 100)
        if (threadId) {
          const {data: thread, error: threadError} = await service.from('customer_chat_threads').select('id,customer_user_id,status').eq('id', threadId).maybeSingle()
          if (threadError) throw threadError
          if (!thread || String(thread.customer_user_id) !== String(user.id)) return json(req, {error: 'Chat thread not found.'}, 404)
          if (thread.status === 'closed') return json(req, {error: 'This chat is closed.'}, 409)
        } else {
          const {data: thread, error: createError} = await service.from('customer_chat_threads').insert({customer_user_id:user.id, subject:text(data.subject, 160) || 'Customer Support', status:'open', priority:'normal'}).select('id').single()
          if (createError) throw createError
          threadId = thread.id
        }
        const {data: message, error: messageError} = await service.from('customer_chat_messages').insert({thread_id:threadId, sender_user_id:user.id, sender_type:'customer', body:bodyText, attachments:Array.isArray(data.attachments) ? data.attachments : []}).select('id,thread_id,sender_user_id,sender_type,body,created_at,read_at').single()
        if (messageError) throw messageError
        const now = new Date().toISOString()
        await service.from('customer_chat_threads').update({last_message_at:now, updated_at:now}).eq('id',threadId).eq('customer_user_id',user.id)
        return json(req, {ok:true, message, thread_id:threadId})
      }

      if (action === 'chat_mark_read') {
        const threadId = text(data.thread_id, 100)
        if (!threadId) return json(req, {error:'Thread id is required.'}, 400)
        const {data: thread, error: threadError} = await service.from('customer_chat_threads').select('id').eq('id',threadId).eq('customer_user_id',user.id).maybeSingle()
        if (threadError) throw threadError
        if (!thread) return json(req, {error:'Chat thread not found.'}, 404)
        const {error} = await service.from('customer_chat_messages').update({read_at:new Date().toISOString()}).eq('thread_id',threadId).eq('sender_type','staff').is('read_at',null)
        if (error) throw error
        return json(req, {ok:true})
      }

      if (action === 'request_quote') {
        const originKey = text(data.origin_key, 100)
        const destKey = text(data.dest_key, 100)
        const transportMode = text(data.transport_mode, 30).toLowerCase()
        const weight = numberOrNull(data.weight_kg, 50000)
        const volume = numberOrNull(data.volume_cbm, 100000)
        const items = numberOrNull(data.items_count, 1000000)
        const serviceLevel = text(data.service_level, 30) || 'standard'
        const incoterm = text(data.incoterm, 12) || 'EXW'
        const notes = text(data.notes, 2000)
        const requestType = text(data.request_type, 24) || 'quote'
        const cargoCountry = text(data.cargo_country, 100)
        const productType = text(data.product_type, 160) || 'General Cargo (No Battery/Screen)'
        const cargoDescription = text(data.cargo_description, 2000)
        const requestedCargoImagePath = text(data.cargo_image_path, 240)
        const requestedMsdsDocumentPath = text(data.msds_document_path, 240)
        // "(No Battery/Screen)" in a product name says what the cargo is NOT; it must not trigger the battery rule.
        const cargoComplianceText = [productType, cargoDescription, notes].filter(Boolean).join(' ').replace(/\(\s*no\s[^)]*\)/gi, ' ')
        const inferredMedical = data.medical_device === true
          || /(medical|medicine|medication|surgical|clinic|hospital|پزیشک|دەرمان|نەشتەرگەری)/i.test(cargoComplianceText)
        const inferredBattery = data.has_battery === true
          || /(battery|batteries|lithium|power\s?bank|باتری|پاتری)/i.test(cargoComplianceText)
        const inferredLiquid = data.has_liquid === true
          || /(liquid|perfume|fragrance|shampoo|\bgel\b|\boil\b|شلە|شلەمەنی|عەتری|پەرفیوم)/i.test(cargoComplianceText)
        if (inferredMedical) {
          return json(req, {error:'ئامێر و کەلوپەلی پزیشکی بە هیچ شێوەیەک وەرناگیرێت.', code:'MEDICAL_EQUIPMENT_PROHIBITED'}, 422)
        }
        if ((inferredBattery || inferredLiquid) && !requestedMsdsDocumentPath) {
          return json(req, {error:'بۆ کاڵای باتری‌دار یان شلەمەنی، فایلێکی MSDS پێویستە.', code:'MSDS_REQUIRED'}, 400)
        }
        let msdsDocumentPath: string | null = null
        if (requestedMsdsDocumentPath) {
          const pathParts = requestedMsdsDocumentPath.split('/')
          const documentName = pathParts.length === 2 ? pathParts[1] : ''
          const documentMatch = documentName.match(/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(pdf|jpg|jpeg|png|webp)$/i)
          const extension = documentMatch?.[2]?.toLowerCase() || ''
          const allowedMimes = CARGO_MSDS_MIMES_BY_EXTENSION[extension]
          if (pathParts.length !== 2 || pathParts[0] !== user.id || !documentMatch || !allowedMimes) {
            return json(req, {error:'Invalid MSDS attachment.', code:'INVALID_MSDS_ATTACHMENT'}, 400)
          }
          const {data: storedDocuments, error: documentListError} = await service.storage
            .from(CARGO_MSDS_BUCKET).list(user.id, {limit:100, search:documentName})
          if (documentListError) throw documentListError
          const storedDocument = (storedDocuments || []).find((document) => document.name === documentName)
          const metadata = storedDocument?.metadata as Record<string, unknown> | null | undefined
          const size = Number(metadata?.size ?? metadata?.contentLength ?? Number.NaN)
          const storedMime = text(metadata?.mimetype ?? metadata?.content_type, 100).toLowerCase()
          if (!storedDocument || !Number.isFinite(size) || size < 1 || size > CARGO_MSDS_MAX_BYTES
              || (storedMime && !allowedMimes.includes(storedMime))) {
            return json(req, {error:'Invalid MSDS attachment.', code:'INVALID_MSDS_ATTACHMENT'}, 400)
          }
          msdsDocumentPath = requestedMsdsDocumentPath
        }
        const provided = (value:unknown) => value != null && value !== ''
        if ((provided(data.items_count) && (!items || !Number.isInteger(items))) ||
            (provided(data.volume_cbm) && volume === null) || (provided(data.weight_kg) && !weight))
          return json(req,{code:'invalid_quantity',error:'Please check the required quote fields.'},400)
        const quantityValid = transportMode === 'sea' ? volume !== null && volume > 0 : weight !== null && weight > 0
        if (originKey.length < 2 || destKey.length < 2 || !['air', 'sea', 'land', 'multimodal'].includes(transportMode) || !['standard', 'express', 'priority'].includes(serviceLevel) || !['EXW', 'FOB', 'CIF', 'DDP'].includes(incoterm) || !['quote', 'shipment'].includes(requestType) || !quantityValid) return json(req, {error: 'Please check the required quote fields.'}, 400)

        let cargoImagePath: string | null = null
        if (requestedCargoImagePath) {
          const pathParts = requestedCargoImagePath.split('/')
          const photoName = pathParts.length === 2 ? pathParts[1] : ''
          const photoMatch = photoName.match(/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(jpg|jpeg|png|webp|avif|gif|heic|heif)$/i)
          const extension = photoMatch?.[2]?.toLowerCase() || ''
          const allowedMimes = CARGO_PHOTO_MIMES_BY_EXTENSION[extension]
          if (pathParts.length !== 2 || pathParts[0] !== user.id || !photoMatch || !allowedMimes) return json(req, {error: 'Invalid cargo image attachment.'}, 400)
          const {data:storedPhotos, error:photoListError} = await service.storage.from(CARGO_PHOTO_BUCKET).list(user.id, {limit: 100, search: photoName})
          if (photoListError) throw photoListError
          const storedPhoto = (storedPhotos || []).find((photo) => photo.name === photoName)
          const metadata = storedPhoto?.metadata as Record<string, unknown> | null | undefined
          const size = Number(metadata?.size ?? metadata?.contentLength ?? Number.NaN)
          const storedMime = text(metadata?.mimetype ?? metadata?.content_type, 100).toLowerCase()
          if (!storedPhoto || !Number.isFinite(size) || size < 1 || size > CARGO_PHOTO_MAX_BYTES || (storedMime && !allowedMimes.includes(storedMime))) return json(req, {error: 'Invalid cargo image attachment.'}, 400)
          cargoImagePath = requestedCargoImagePath
        }

        // Check the same normalized payload on a retry. The profile name
        // and telephone number are not part of the submission identity.
        const submission = data.submission_id ?? null
        if (submission !== null && (typeof submission !== 'string' ||
          !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(submission))) {
          return json(req,{error:'Invalid request reference.'},400)
        }
        const content = {
          origin_key: originKey,
          dest_key: destKey,
          transport_mode: transportMode,
          weight_kg: weight,
          volume_cbm: volume,
          items_count: items,
          service_level: serviceLevel,
          incoterm,
          request_type: requestType,
          cargo_country: cargoCountry || null,
          product_type: productType,
          cargo_description: cargoDescription || null,
          cargo_image_path: cargoImagePath,
          has_battery: inferredBattery,
          has_liquid: inferredLiquid,
          medical_device: inferredMedical,
          msds_provided: Boolean(msdsDocumentPath),
          msds_document_path: msdsDocumentPath,
          notes: notes || null,
        }
        const digest = submission ? Array.from(new Uint8Array(
          await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(content)))
        ), b=>b.toString(16).padStart(2,'0')).join('') : null
        const {data: rows, error} = await service.from('quote_requests').insert({
          customer_user_id: user.id,
          customer_name: customer.name || user.user_metadata?.full_name || ownAddress(user.email) || 'Customer',
          customer_phone: customer.phone || user.phone || null,
          ...content, status:'pending',
          ...(submission ? {submission_id:submission,submission_hash:digest} : {}),
        }).select('id').single()
        if (submission && error?.code==='23505') {
          const prior=await service.from('quote_requests').select('id,submission_hash')
            .eq('customer_user_id',user.id).eq('submission_id',submission).maybeSingle()
          if (prior.error) throw prior.error
          if (!prior.data?.id || prior.data.submission_hash!==digest)
            return json(req,{code:'request_changed',error:'Review the previous request before submitting.'},409)
          return json(req,{ok:true,request:{id:prior.data.id},replayed:true},200)
        }
        if (error) throw error
        return json(req, {ok: true, request: rows}, 201)
      }

      if (action === 'prealert_add') {
        const origin = text(data.origin, 12).toLowerCase() || 'dubai'
        if (!PREALERT_ORIGINS.includes(origin)) return json(req, {error: 'شوێنی ناردن دروست نییە.', code: 'prealert_origin'}, 400)
        const numbers = prealertNumbers(data.tracking_numbers)
        if (!numbers.length || numbers.length > PREALERT_MAX_PER_REQUEST) {
          return json(req, {error: `لە یەک جاردا 1 تا ${PREALERT_MAX_PER_REQUEST} ژمارەی تراکینگ بنووسە.`, code: 'prealert_count'}, 400)
        }
        const description = prealertNote(data.description)
        let boxes: number | null = null
        if (data.expected_boxes !== undefined && data.expected_boxes !== null && data.expected_boxes !== '') {
          boxes = Number(data.expected_boxes)
          if (!Number.isInteger(boxes) || boxes < 1 || boxes > 9999) return json(req, {error: 'ژمارەی کارتۆن دەبێت 1 تا 9999 بێت.', code: 'prealert_boxes'}, 400)
        }
        const {data: rows, error} = await service.rpc('cargo_prealert_add', {
          p_customer_id: customer.id, p_origin: origin, p_trackings: numbers, p_description: description || null,
          p_expected_boxes: boxes, p_user_id: user.id, p_staff_id: null,
        })
        if (error) {
          const known = PREALERT_ERRORS.find(([pattern]) => pattern.test(String(error.message || '')))
          if (known) return json(req, {error: known[3], code: known[2]}, known[1])
          throw error
        }
        const results = (Array.isArray(rows) ? rows : []).map((row: Record<string, any>) => {
          const result = PREALERT_RESULTS.has(String(row.result)) ? String(row.result) : 'invalid'
          // Nothing about a number held by someone else goes back, not even its id.
          return {tracking_number: String(row.tracking_number ?? ''), result, ...(['added', 'exists', 'received'].includes(result) && row.prealert_id ? {id: String(row.prealert_id)} : {})}
        })
        const summary: Record<string, number> = {added: 0, exists: 0, received: 0, taken: 0, invalid: 0}
        for (const row of results) summary[row.result] += 1
        return json(req, {ok: true, results, summary, prealerts: await customerPrealerts(service, String(customer.id))})
      }

      if (action === 'prealert_cancel') {
        const id = text(data.id, 64)
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return json(req, {error: 'Pre-alert id is required.'}, 400)
        // Only the customer's own number, and only while it is still waiting.
        const {data: row, error} = await service.from('cargo_prealerts')
          .update({status: 'cancelled', cancelled_at: new Date().toISOString()})
          .eq('id', id).eq('directory_customer_id', customer.id).eq('status', 'waiting')
          .select('id').maybeSingle()
        if (error) throw error
        if (!row) return json(req, {error: 'ئەم ژمارەیە نەدۆزرایەوە یان کاڵاکەی گەیشتووە.', code: 'prealert_not_waiting'}, 409)
        return json(req, {ok: true, id: String(row.id), prealerts: await customerPrealerts(service, String(customer.id))})
      }
      return json(req, {error: 'Unsupported customer action.'}, 400)
    }


    const shipmentSelect = 'id,tracking_id,tracking_number,customer_gc_code,customer_name,origin,destination,origin_key,dest_key,type,transport_mode,status,operational_status,current_step_index,current_location_label,current_lat,current_lng,tracking_updated_at,total_amount,paid_amount,eta,items_count,box_count,carton_count,weight_kg,cargo_description,directory_customer_id,created_at,updated_at'
    const [ownedLinksResult, ownCargoResult, userShipmentsResult, directoryShipmentsResult] = await Promise.all([
      service.from('shipment_customer_links').select('shipment_id,customer_directory_id,customer_user_id,customer_gc_code').eq('customer_directory_id', customer.id).limit(2000),
      service.from('shipment_cargo_items').select('id,shipment_id,customer_directory_id,item_name,quantity_pc,box_count,weight_kg,item_status,notes,declared_value,currency,created_at').eq('customer_directory_id', customer.id).order('created_at', {ascending:false}).limit(2000),
      service.from('shipments').select(shipmentSelect).eq('customer_user_id', user.id).order('created_at', {ascending:false}).limit(100),
      service.from('shipments').select(shipmentSelect).eq('directory_customer_id', customer.id).order('created_at', {ascending:false}).limit(100),
    ])
    const initialResults = [ownedLinksResult, ownCargoResult, userShipmentsResult, directoryShipmentsResult]
    const initialFailed = initialResults.find((result:any) => result?.error)
    if (initialFailed?.error) throw initialFailed.error
    const ownedLinks = ownedLinksResult.data || []
    const ownCargoAll = ownCargoResult.data || []
    const relatedIds = new Set<string>()
    for (const link of ownedLinks) if (link.shipment_id) relatedIds.add(String(link.shipment_id))
    for (const item of ownCargoAll) if (item.shipment_id) relatedIds.add(String(item.shipment_id))
    let relatedShipments:any[] = []
    if (relatedIds.size) {
      const relatedResult = await service.from('shipments').select(shipmentSelect).in('id', [...relatedIds]).order('created_at', {ascending:false}).limit(1000)
      if (relatedResult.error) throw relatedResult.error
      relatedShipments = relatedResult.data || []
    }
    const shipmentMap = new Map<string, any>()
    for (const item of userShipmentsResult.data || []) {
      if (!item.directory_customer_id || String(item.directory_customer_id) === String(customer.id)) shipmentMap.set(String(item.id), item)
    }
    for (const item of directoryShipmentsResult.data || []) shipmentMap.set(String(item.id), item)
    for (const item of relatedShipments) shipmentMap.set(String(item.id), item)
    const shipmentRows = [...shipmentMap.values()].sort((a:any,b:any) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()).slice(0,100)
    const shipmentIds = shipmentRows.map((item:any) => String(item.id)).filter(Boolean)
    const ownCargoRows = ownCargoAll.filter((item:any) => shipmentIds.includes(String(item.shipment_id))).map((item:any) => ({
      id:item.id, shipment_id:String(item.shipment_id), item_name:item.item_name || 'Cargo item',
      quantity_pc:Number(item.quantity_pc || 0), box_count:Number(item.box_count || 0),
      weight_kg:Number(item.weight_kg || 0), item_status:item.item_status || null,
      notes:item.notes || null, declared_value:item.declared_value ?? null, currency:item.currency || null,
      created_at:item.created_at || null
    }))
    let membershipRows:any[] = []
    let cargoOwnershipRows:any[] = []
    if (shipmentIds.length) {
      const [membershipResult, cargoMembershipResult] = await Promise.all([
        service.from('shipment_customer_links').select('shipment_id,customer_directory_id').in('shipment_id', shipmentIds).limit(5000),
        service.from('shipment_cargo_items').select('shipment_id,customer_directory_id').in('shipment_id', shipmentIds).limit(5000),
      ])
      if (membershipResult.error) throw membershipResult.error
      if (cargoMembershipResult.error) throw cargoMembershipResult.error
      membershipRows = membershipResult.data || []
      cargoOwnershipRows = cargoMembershipResult.data || []
    }
    // Build a distinct owner set from membership links, the primary directory
    // owner, and actual cargo. This remains conservative if a link row is stale
    // or temporarily missing, preventing consolidated-shipment data leaks.
    const ownersByShipment = new Map<string, Set<string>>()
    const addOwner = (shipmentId:any, directoryId:any) => {
      if (!shipmentId || !directoryId) return
      const key = String(shipmentId)
      if (!ownersByShipment.has(key)) ownersByShipment.set(key, new Set<string>())
      ownersByShipment.get(key)!.add(String(directoryId))
    }
    for (const link of membershipRows) addOwner(link.shipment_id, link.customer_directory_id)
    for (const item of shipmentRows) addOwner(item.id, item.directory_customer_id)
    for (const item of cargoOwnershipRows) addOwner(item.shipment_id, item.customer_directory_id)
    const membershipCount = new Map<string, number>()
    for (const [key, owners] of ownersByShipment) membershipCount.set(key, owners.size)
    const directOwnedShipmentIds = new Set((userShipmentsResult.data || [])
      .filter((item:any) => !item.directory_customer_id || String(item.directory_customer_id) === String(customer.id))
      .map((item:any) => String(item.id)))
    const ownCargoByShipment=new Map<string,any[]>()
    for(const item of ownCargoRows){
      const key=String(item.shipment_id)
      if(!ownCargoByShipment.has(key))ownCargoByShipment.set(key,[])
      ownCargoByShipment.get(key)!.push(item)
    }
    const soloShipmentIds=shipmentRows.filter((item:any)=>{
      const owners=membershipCount.get(String(item.id))||0
      return owners===1||(owners===0&&directOwnedShipmentIds.has(String(item.id)))
    }).map((item:any)=>String(item.id))
    const safeShipments=shipmentRows.map((item:any)=>{
      const key=String(item.id)
      const mine=ownCargoByShipment.get(key)||[]
      const shared=(membershipCount.get(key)||0)>1
      const ownPieces=mine.reduce((sum:number,row:any)=>sum+Number(row.quantity_pc||0),0)
      const ownBoxes=mine.reduce((sum:number,row:any)=>sum+Number(row.box_count||0),0)
      const ownWeight=mine.reduce((sum:number,row:any)=>sum+Number(row.weight_kg||0),0)
      const ownDescription=mine.slice(0,8).map((row:any)=>String(row.item_name||'').trim()).filter(Boolean).join(' · ')
      return {
        ...item,
        tracking_id:item.tracking_id||item.tracking_number||null,
        customer_gc_code:customer.gc_code||customer.code||null,
        customer_name:customer.name||user.user_metadata?.full_name||ownAddress(user.email)||'Customer',
        status:item.operational_status||item.status||null,
        total_amount:shared?null:item.total_amount,
        paid_amount:shared?null:item.paid_amount,
        items_count:shared?ownPieces:(mine.length?ownPieces:item.items_count),
        box_count:shared?ownBoxes:(mine.length?ownBoxes:item.box_count),
        weight_kg:shared?ownWeight:(mine.length?ownWeight:item.weight_kg),
        cargo_description:shared?(ownDescription||'کاڵای تایبەت بە هەژماری تۆ'):(ownDescription||item.cargo_description),
        customer_cargo_count:mine.length,
        is_consolidated:shared
      }
    })
    const cargoProgress: {total?: number, unavailable?: boolean} = {}
    const cargoLinesPromise=customerCargoLines(service,String(customer.id),cargoProgress)
    const cargoAccountPromise=customerCargoAccount(service,String(customer.id))
    const prealertsPromise=customerPrealerts(service,String(customer.id))
    const financeCode=String(customer.gc_code||customer.code||'').normalize('NFKC').trim().toUpperCase()
    const [notifications,preferences,quotes,documentsByUser,invoicesByUser,events,receipts,chatThreads,customerTransactions]=await Promise.all([
      inboxRequest(service,user.id,customer),
      service.from('customer_notification_preferences').select('email_enabled,whatsapp_enabled,sms_enabled,in_app_enabled,quiet_hours_start,quiet_hours_end,updated_at').eq('customer_user_id',user.id).maybeSingle(),
      service.from('quote_requests').select('id,origin_key,dest_key,transport_mode,weight_kg,volume_cbm,status,quoted_amount,currency,valid_until,created_at').eq('customer_user_id',user.id).order('created_at',{ascending:false}).limit(30),
      service.from('shipment_documents').select('id,shipment_id,document_type,title,file_url,is_public,document_status,created_at').eq('customer_user_id',user.id).order('created_at',{ascending:false}).limit(30),
      service.from('shipment_invoices').select('id,invoice_number,shipment_id,line_items,subtotal,discount,previous_debt,additional_charges,tax,total,paid_total,currency,status,due_at,invoice_date,receipt_no,bill_to_name,bill_to_address,payment_method,notes,issued_at,created_at').eq('customer_user_id',user.id).order('created_at',{ascending:false}).limit(50),
      shipmentIds.length?service.from('shipment_tracking_events').select('id,shipment_id,status_key,title,note,location_label,lat,lng,occurred_at,photos').in('shipment_id',shipmentIds).eq('is_public',true).order('occurred_at',{ascending:false}).limit(200):Promise.resolve({data:[],error:null}),
      service.from('warehouse_receipts').select('id,batch_code,warehouse,source_warehouse,location,stage,photo_taken_at,gc_code,gc_code_detected,verification_status,photos,shipment_id,received_at,carton_count,weight_actual,created_by_name,scan_code,notes').eq('directory_customer_id',customer.id).order('received_at',{ascending:false}).limit(50),
      service.from('customer_chat_threads').select('id,subject,status,priority,last_message_at,created_at').eq('customer_user_id',user.id).neq('status','closed').order('last_message_at',{ascending:false}).limit(30),
      financeCode ? service.from('finance_transactions').select('id,type,gc_code,amount_usd,reference,created_at').eq('gc_code',financeCode).in('type',['customer_charge','customer_payment','refund','adjustment']).order('created_at',{ascending:false}).limit(100) : Promise.resolve({data:[],error:null}),
    ])
    const firstResults=[preferences,quotes,documentsByUser,invoicesByUser,events,receipts,chatThreads,customerTransactions]
    const firstFailure=firstResults.find((result:any)=>result?.error)
    if(firstFailure?.error)throw firstFailure.error
    const customerReceipts = await prepareReceipts(service,customer,receipts.data || [])
    if (notifications.status===403) return json(req,{error:'forbidden'},403)
    // A temporary inbox failure must not hide a customer's shipments or imply
    // they have no unread messages. Allow a separate read-only retry.
    const inbox = await inboxPage(service,customer,notifications.data,'all',null,customerReceipts)
    // Include public documents and legacy invoices attached to single-owner
    // shipments even when older staff records predate customer_user_id linking.
    // Never attach an unowned invoice/document from a consolidated shipment.
    const [soloDocumentsResult, soloInvoicesResult] = await Promise.all([
      soloShipmentIds.length ? service.from('shipment_documents').select('id,shipment_id,document_type,title,file_url,is_public,document_status,created_at').in('shipment_id',soloShipmentIds).is('customer_user_id',null).eq('is_public',true).order('created_at',{ascending:false}).limit(100) : Promise.resolve({data:[],error:null}),
      soloShipmentIds.length ? service.from('shipment_invoices').select('id,invoice_number,shipment_id,line_items,subtotal,discount,previous_debt,additional_charges,tax,total,paid_total,currency,status,due_at,invoice_date,receipt_no,bill_to_name,bill_to_address,payment_method,notes,issued_at,created_at').in('shipment_id',soloShipmentIds).is('customer_user_id',null).order('created_at',{ascending:false}).limit(100) : Promise.resolve({data:[],error:null}),
    ])
    if(soloDocumentsResult.error)throw soloDocumentsResult.error
    if(soloInvoicesResult.error)throw soloInvoicesResult.error
    const documentMap=new Map<string,any>()
    for(const row of documentsByUser.data||[])documentMap.set(String(row.id),row)
    for(const row of soloDocumentsResult.data||[])documentMap.set(String(row.id),row)
    const documents=[...documentMap.values()].sort((a:any,b:any)=>new Date(b.created_at||0).getTime()-new Date(a.created_at||0).getTime()).slice(0,100)
    const invoiceMap=new Map<string,any>()
    for(const row of invoicesByUser.data||[])invoiceMap.set(String(row.id),row)
    for(const row of soloInvoicesResult.data||[])invoiceMap.set(String(row.id),row)
    const invoices=[...invoiceMap.values()].sort((a:any,b:any)=>new Date(b.created_at||0).getTime()-new Date(a.created_at||0).getTime()).slice(0,100)
    const invoiceIds=invoices.map((item:any)=>item.id).filter(Boolean)
    const [payments,pods,ledger,packages]=await Promise.all([
      invoiceIds.length?service.from('payment_transactions').select('id,invoice_id,shipment_id,provider,transaction_type,status,amount,currency,method,paid_at,created_at').in('invoice_id',invoiceIds).order('created_at',{ascending:false}).limit(100):Promise.resolve({data:[],error:null}),
      soloShipmentIds.length?service.from('delivery_proofs').select('shipment_id,delivered_at,receiver_name,note,photo_urls,latitude,longitude,created_at').in('shipment_id',soloShipmentIds).order('created_at',{ascending:false}).limit(30):Promise.resolve({data:[],error:null}),
      soloShipmentIds.length?service.from('shipment_financial_ledger').select('shipment_id,entry_type,amount,currency,reference,note,created_at').in('shipment_id',soloShipmentIds).order('created_at',{ascending:false}).limit(200):Promise.resolve({data:[],error:null}),
      soloShipmentIds.length?service.from('shipment_packages').select('id,shipment_id,package_code,package_type,description,weight_kg,metadata').in('shipment_id',soloShipmentIds).order('created_at',{ascending:false}).limit(200):Promise.resolve({data:[],error:null}),
    ])
    const secondResults=[payments,pods,ledger,packages]
    const secondFailure=secondResults.find((result:any)=>result?.error)
    if(secondFailure?.error)throw secondFailure.error
    const cargoLines=await cargoLinesPromise
    const erbilNotice=await customerErbilNotice(service,user.id,customer.id,cargoLines,preferences.data?.in_app_enabled!==false)
    const cargoAccount=await cargoAccountPromise
    const prealerts=await prealertsPromise
    return json(req,{
      ok:true,
      profile:{
        id:customer.id,code:customer.gc_code||customer.code||null,
        name:customer.name||user.user_metadata?.full_name||ownAddress(user.email)||'Customer',
        email:ownAddress(customer.email)||ownAddress(user.email)||null,phone:customer.phone||customer.phone2||user.phone||null,
        whatsapp_phone:customer.whatsapp_phone||customer.phone||customer.phone2||user.phone||null,
        whatsapp_group_name:customer.whatsapp_group_name||(customer.gc_code?String(customer.gc_code).replace(/^GC-/,'Gc-'):null),
        purchase_first_name:customer.purchase_first_name||(customer.gc_code?String(customer.gc_code).replace(/^GC-/,'Gc-'):null),
        purchase_last_name:customer.purchase_last_name||customer.name||user.user_metadata?.full_name||ownAddress(user.email)||'Customer',
        preferred_language:customer.preferred_language||user.user_metadata?.preferred_language||'ckb',
        avatar_url:user.user_metadata?.avatar_url||null
      },
      shipments:safeShipments,cargo_items:ownCargoRows,notifications:inbox?.notifications || [],inbox:inbox?.inbox || {unavailable:true},
      quotes:quotes.data||[],documents,pods:pods.data||[],invoices,
      payments:payments.data||[],customer_transactions:customerTransactions.data||[],events:events.data||[],ledger:ledger.data||[],receipts:customerReceipts,
      packages:packages.data||[],chat_threads:chatThreads.data||[],cargo_lines:cargoLines,erbil_notice:erbilNotice,cargo_account:cargoAccount ?? null,prealerts,
      cargo_lines_unavailable:!!cargoProgress.unavailable,
      cargo_lines_total:cargoProgress.total ?? null,
      cargo_account_unavailable:cargoAccount === undefined || (cargoAccount === null && (cargoLines.length > 0 || !!cargoProgress.unavailable)),
      notification_preferences:preferences.data||{email_enabled:false,whatsapp_enabled:false,sms_enabled:false,in_app_enabled:true}
    })
  } catch (error) {
    console.error('customer-self error', error instanceof Error ? error.message : JSON.stringify(error))
    return json(req, {error: 'Customer data could not be loaded.'}, 500)
  }
})
