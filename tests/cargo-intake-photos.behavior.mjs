// Exercise the deployed handler's multipart protocol with no network or real accounts.
// Storage, Supabase queries and the SQL transaction are fakes. SQL locking has its own tests.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const staff = { id: crypto.randomUUID(), role: 'warehouse_uae', is_active: true }
const customer = { id: crypto.randomUUID(), gc_code: 'GC-1234', name: 'Test', auth_user_id: crypto.randomUUID() }
const load = { id: crypto.randomUUID(), origin: 'dubai', mode: 'land', load_code: '1', status: 'receiving' }
const batch = crypto.randomUUID()
const parcel = {tracking_number:'JTE123456789', load_id:load.id, item_id:crypto.randomUUID(), gc_code:customer.gc_code}
const stale = {batch:crypto.randomUUID(), paths:Array.from({length:101},(_,i)=>'expired/'+i)}
const expired = new Set(stale.paths), signatures = []
let purged = false
const item = { id: parcel.item_id, load_id: load.id, directory_customer_id: customer.id, gc_code: customer.gc_code,
  customer_label: customer.name, item_type: 'SHEIN', boxes: 2, pieces: 0, dubai_photos: [] }
const stickers = []
let stickerWrites = 0
const uploads = new Set(), notices = [], audit = [], stages = []
let binding, received = false, transactions = 0, failAt = -1
const ok = data => ({ data, error: null })
const admin = {
  auth: { getUser: async () => ok({ user: { id: staff.id } }) },
  from(table) {
    const filters = {}
    const rows = { staff, cargo_loads: load, customer_directory: customer, cargo_rate_card: null,
      cargo_customer_rates: null, gc_erbil_load_totals: null, cargo_load_items: item, gc_erbil_receipt_lines: item }
    return {
      select() { return this }, eq(key,value) { filters[key] = value; return this }, or() { return this },
      async maybeSingle() { assert.ok(Object.hasOwn(rows,table),table); return ok(rows[table]) },
      async limit() {
        if (table === 'cargo_parcels') return ok(received ? [parcel] : [])
        if (table === 'cargo_prealerts') return ok([])
        assert.equal(table,'customer_directory')
        return ok([customer])
      },
      order(column) {
        if (table !== 'cargo_parcels') return this
        assert.equal(column, 'carton_no')
        assert.deepEqual(filters, {item_id:item.id, load_id:load.id, created_by:staff.id, kind:'sticker', receive_session:batch})
        return Promise.resolve(ok([...stickers]))
      },
      async range() { assert.equal(table,'gc_cargo_packing_rows'); return ok([parcel,...stickers]) },
      async insert(row) {
        if (table === 'cargo_parcels') { stickerWrites++; stickers.push(...row); return ok(null) }
        assert.equal(table,'staff_activity_log')
        audit.push(row)
        return ok(null)
      },
      async upsert(row) { assert.equal(table,'customer_notifications'); notices.push(row); return ok(null) },
    }
  },
  storage: { from(bucket) {
    assert.equal(bucket, 'warehouse-receipts')
    return {
      async upload(path, file, options) {
        assert.ok(path.startsWith('cargo/' + load.id + '/dubai/'))
        assert.equal(file.type, 'image/png')
        assert.equal(options.upsert, false)
        assert.ok(!uploads.has(path))
        if (uploads.size === failAt) return { error: { message: 'fixture upload failure' } }
        uploads.add(path)
        return ok({path})
      },
      async remove(paths) {
        assert.ok(paths.length <= 100)
        for (const path of paths) assert.ok(expired.delete(path) || uploads.delete(path))
        return ok([])
      },
      async createSignedUrls(paths) {
        assert.ok(paths.length <= 100)
        signatures.push(...paths)
        return ok(paths.map(path=>({path, signedUrl:'https://fixture.invalid/'+path})))
      },
    }
  }},
  async rpc(name, args) {
    if (name === 'cargo_photo_expired_v1') return ok(purged ? null : stale)
    if (name === 'cargo_photo_purged_v1') {
      assert.equal(args.p_batch,stale.batch)
      assert.equal(expired.size,0)
      purged = true
      return ok(null)
    }
    assert.equal(args.p_actor, staff.id)
    assert.equal(args.p_load_id, load.id)
    assert.equal(args.p_batch, batch)
    assert.equal(args.p_total, 1000)
    assert.ok(args.p_binding && typeof args.p_binding === 'object')
    binding ??= JSON.stringify(args.p_binding)
    if (JSON.stringify(args.p_binding) !== binding) return {error:{message:'cargo_photo_mismatch'}}
    assert.equal(args.p_binding.origin, load.origin)
    assert.equal(args.p_binding.received_on, '2026-12-29')
    const saved = item.dubai_photos
    if (name === 'cargo_photo_stage_v1') {
      if (args.p_photos.length) {
        assert.equal(args.p_offset, saved.length)
        assert.ok(args.p_photos.length <= 8)
        for (const photo of args.p_photos) assert.ok(uploads.has(photo.path) && photo.at)
        saved.push(...args.p_photos)
        stages.push(args.p_offset)
      }
      return ok({ next_offset: saved.length, item_id: received ? item.id : null })
    }
    assert.equal(name, 'cargo_photo_receive_v1', 'no regular receive RPC for a staged upload')
    if (saved.length !== args.p_total) return {error:{message:'cargo_photo_incomplete'}}
    assert.equal(args.p_args.p_customer_id, customer.id)
    assert.equal(args.p_args.p_boxes, 2)
    assert.equal(args.p_binding.stickers, true)
    assert.equal(args.p_args.p_tracking, parcel.tracking_number)
    assert.ok(args.p_args.p_review)
    assert.equal(args.p_args.p_item_type, 'SHEIN')
    assert.ok(!Object.hasOwn(args.p_args, 'p_photos'))
    // The service-only receive RPC checks the whole intake against the staged metadata.
    for (const key of ['customer_id','gc_code','label','item_type','tracking','received_on','boxes','pieces',
      'dubai_weight_kg','cbm','carrier','read_method','review']) {
      const field = key === 'dubai_weight_kg' ? 'weight' : key
      assert.equal(JSON.stringify(args.p_args['p_'+key] ?? null), JSON.stringify(args.p_binding[field] ?? null), key)
    }
    const replayed = received
    if (!replayed) transactions++
    received = true
    return ok({item,replayed})
  },
}

const source = readFileSync(new URL('../supabase/functions/cargo-loads/index.ts', import.meta.url), 'utf8')
const code = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
let handler
runInNewContext(code, {
  exports: {}, Request, Response, Headers, URL, File, FormData, crypto, console: {error(){},warn(){}},
  Deno: { env: {get: () => 'fixture'}, serve: fn => { handler = fn } },
  require(id) {
    if (id === 'npm:@supabase/supabase-js@2') return {createClient: () => admin}
    if (id === '../_shared/assured-user.ts') return {assuredUser: (_req,user) => user}
    if (id === '../_shared/iqd-market.ts' || id === '../_shared/receipt-credits.ts') return {}
    throw Error('Unexpected import: ' + id)
  },
}, {filename:'cargo-loads/index.ts',timeout:3000})
const sample = new File([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')], 'image.png', { type:'image/png' })
async function send(offset, count, extra={}, authenticated=true) {
  const form = new FormData()
  const fields = {action:offset === null ? 'receive' : 'receive_photo_batch', load_id:load.id, gc_code:customer.gc_code,
    tracking_number:parcel.tracking_number, item_type:'SHEIN', stickers:1, boxes:2, pieces:0, received_on:'2026-12-29', photo_batch:batch, photo_total:1000,
    ...(offset === null ? {} : {photo_offset:offset}), ...extra }
  for (const [key,value] of Object.entries(fields)) form.set(key, String(value))
  for (let n=0;n<count;n++) form.append('photos',sample)
  const request = new Request('https://fixture.invalid/functions/v1/cargo-loads', {
    method:'POST', headers:authenticated ? {Authorization:'Bearer fixture'} : {}, body:form,
  })
  const response = await handler(request)
  return {status:response.status, body:await response.json()}
}
const rejected = async (result, ...allowed) => {
  const {status,body} = await result
  assert.ok(allowed.includes(status), JSON.stringify({status,body}))
  assert.notEqual(body.ok, true)
}
await rejected(send(0, 8, {}, false),401)
staff.role = 'warehouse_china'
await rejected(send(0, 8),403)
await rejected(send(null, 0),403)
staff.role = 'warehouse_uae'
load.status = 'shipped'
await rejected(send(0, 8),409)
load.status = 'receiving'
await rejected(send(0, 8, {photo_total:1001}),400)
await rejected(send(0, 9),400)
await rejected(send(0, 0),400)
await rejected(send(null, 1),400)
assert.equal(uploads.size,0)
assert.equal(stages.length,0)

for (let offset=0; offset<1000; offset+=8) {
  const {status,body} = await send(offset,8)
  assert.equal(status,200,JSON.stringify(body))
  assert.equal(body.photo_batch,batch)
  assert.equal(body.next_offset,offset+8)
  assert.equal(body.ok,true)
  if (offset===0) {
    assert.equal(purged,true)
    await rejected(send(null,0),400,409)
    await rejected(send(16,8),409)
    await rejected(send(8,8,{boxes:3}),400,409)
    const retry = await send(0,8)
    assert.equal(retry.status,200)
    assert.equal(retry.body.next_offset,8)
    assert.equal(stages.length,1)
    assert.equal(uploads.size,8)
    failAt = 10
    await rejected(send(8,8),502)
    assert.equal(uploads.size,8,'roll back just the failed part')
    failAt = -1
  }
}
assert.equal(stages.length,125)
assert.equal(uploads.size,1000)
assert.equal(new Set(item.dubai_photos.map(p=>p.path)).size,1000)
assert.equal(transactions + notices.length + audit.length,0)
const receipt = await send(null,0)
assert.equal(receipt.status,200,JSON.stringify(receipt.body))
assert.equal(receipt.body.item.dubai_photo_count,1000)
assert.ok(!JSON.stringify(receipt.body).includes('cargo/' + load.id))
assert.match(receipt.body.whatsapp_text,/1000 وێنە/)
assert.equal(receipt.body.stickers_failed,false)
assert.equal(stickers.length,1,'courier number already labels carton one')
assert.equal(stickers[0].carton_no,2)
assert.equal(stickers[0].receive_session,batch)
const codes = body => body.sticker_set.stickers.map(s=>s.code)
assert.deepEqual(codes(receipt.body),[parcel.tracking_number,stickers[0].tracking_number])
const replay = await send(null,0)
assert.equal(replay.status,200,'retry after missing receipt response')
assert.equal(replay.body.replayed,true)
assert.equal(replay.body.stickers_failed,false)
assert.deepEqual(codes(replay.body),codes(receipt.body))
const savedSticker = stickers.pop()
const missing = await send(null,0)
assert.equal(missing.status,200)
assert.equal(missing.body.stickers_failed,true)
assert.equal(missing.body.sticker_set,null)
assert.equal(stickerWrites,1,'retry never generates a new sticker')
stickers.push(savedSticker)
assert.equal(transactions,1)
assert.equal(notices.length,1)
assert.equal(audit.length,1)
assert.equal(JSON.parse(audit[0].details).photos,1000)
const detail = await handler(new Request('https://fixture.invalid/functions/v1/cargo-loads?view=item&id='+item.id, {
  headers:{Authorization:'Bearer fixture'},
}))
assert.equal(detail.status,200)
const line = await detail.json()
assert.equal(line.dubai_photos.length,1000)
assert.deepEqual(codes(line),[savedSticker.tracking_number])
assert.deepEqual(signatures,item.dubai_photos.map(p=>p.path))
console.log('PASS origin intake permissions, upload limits, failed part, retries, 1000 photos, sticker recovery, one receipt and notice')
