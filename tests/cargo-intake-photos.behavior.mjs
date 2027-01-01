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
  exports: {}, Request, Response, Headers, URL, File, FormData, crypto, TextEncoder, console: {error(){},warn(){}},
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
  for (const [key,value] of Object.entries(fields)) if (value !== undefined) form.set(key, String(value))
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

// Next intake. Exercise the handler itself, including retries with a different
// order, not just an imitation of the form in a browser.
received = false
item.dubai_photos = []
item.updated_at = '2026-12-29T15:40:36.000Z'
item.pieces = 20
item.boxes = 0
const tickets = Array.from({length:20}, (_,i) => 'JTE3000000000' + String(i).padStart(2,'0'))
parcel.tracking_number = tickets[0]
const normal = {photo_total:20, photo_batch:crypto.randomUUID(), photo_pieces:'1', pieces:20, boxes:0, stickers:0,
  tracking_number:tickets[0], photo_tracking:JSON.stringify(tickets)}
let conflict = null, digest, tag, booked = 0
const originalRpc = admin.rpc
admin.rpc = async function(name, a) {
  if (name === 'cargo_photo_expired_v1') return originalRpc(name, a)
  if (name === 'cargo_photo_conflict_v1') {
    assert.equal(a.p_customer_id, customer.id)
    assert.equal(a.p_tracks[0], tickets[0])
    if (a.p_tracks.length === 20) assert.equal(a.p_tracks.at(-1), tickets.at(-1))
    return ok(conflict)
  }
  if (name === 'cargo_photo_waybills_v1') {
    assert.equal(a.p_item_id,item.id)
    return ok(Object.fromEntries(item.dubai_photos.map((p,i)=>[p.path,{tracking:tickets[i],booked:true}])))
  }
  if (name === 'cargo_tag_photos_v1') {
    assert.equal(a.p_customer_id,customer.id)
    assert.equal(a.p_item_id,item.id)
    assert.equal(a.p_actor,staff.id)
    tag = a.p_changes
    return ok(tag.length)
  }
  assert.equal(a.p_actor, staff.id)
  assert.equal(a.p_load_id, load.id)
  assert.equal(a.p_binding.photo_pieces, true)
  assert.match(a.p_binding.photo_key,/^[0-9a-f]{64}$/)
  if (a.p_total===20) {
    assert.equal(a.p_batch, normal.photo_batch)
    digest ??= a.p_binding.photo_key
    if (a.p_binding.photo_key!==digest) return {error:{message:'cargo_photo_mismatch'}}
  }
  if (name === 'cargo_photo_stage_v1') {
    if (a.p_photos.length) {
      assert.equal(a.p_offset, item.dubai_photos.length)
      item.dubai_photos.push(...a.p_photos)
    }
    return ok({ next_offset:item.dubai_photos.length, item_id:received ? item.id : null })
  }
  assert.equal(name,'cargo_receive_photo_links_v1')
  assert.equal(a.p_args.p_customer_id,customer.id)
  assert.equal(a.p_args.p_boxes,0)
  assert.equal(a.p_args.p_pieces,new Set(a.p_tracks).size)
  if (a.p_total===20) {
    assert.equal(a.p_photos,null)
    assert.equal(item.dubai_photos.length,20)
    assert.deepEqual([...a.p_tracks],tickets)
  } else {
    assert.equal(a.p_photos.length,3)
    assert.deepEqual([...a.p_tracks], [tickets[0],tickets[1],tickets[0]])
    item.dubai_photos = a.p_photos
    item.pieces = a.p_args.p_pieces
  }
  const replayed = received
  if (!replayed) booked++
  received = true
  return ok({item,replayed})
}
const stage = (offset, extra={}) => send(offset,Math.min(8,20-offset),{...normal,...extra})
await rejected(stage(0, {photo_tracking:'[]'}),400)
await rejected(stage(0, {photo_tracking:'[null]'}),400)
await rejected(stage(0, {photo_tracking:JSON.stringify([...tickets.slice(0,-1),'GC-349'])}),400)
await rejected(stage(0, {photo_tracking:JSON.stringify([...tickets.slice(0,-1),tickets[0]])}),400)
await rejected(stage(0, {pieces:21}),400)
await rejected(stage(0, {boxes:1}),400)
await rejected(stage(0, {photo_pieces:0}),400)
await rejected(stage(0, {stickers:1}),400)
await rejected(stage(0, {tracking_number:tickets[1]}),400)
customer.is_active=false
await rejected(stage(0),400)
customer.is_active=true
conflict = {duplicate:true,index:16}
const blocked = await stage(0)
assert.equal(blocked.status,409,JSON.stringify(blocked.body))
assert.equal(blocked.body.index,16)
assert.equal(blocked.body.code,'photo_conflict')
conflict = {duplicate:false,index:4}
await rejected(stage(0),409)
assert.equal(uploads.size,1000,'nothing uploaded on stale or forbidden submissions')
conflict = null
const first = await stage(0)
assert.equal(first.status,200,JSON.stringify(first.body))
const swapped = [...tickets]
;[swapped[1],swapped[2]] = [swapped[2],swapped[1]]
await rejected(stage(8,{photo_tracking:JSON.stringify(swapped)}),409)
assert.equal(uploads.size,1008)
assert.equal((await stage(8)).body.next_offset,16)
assert.equal((await stage(16)).body.next_offset,20)
assert.equal(notices.length,1,'no new notification for partial uploads')
const finish = await send(null,0,normal)
assert.equal(finish.status,200,JSON.stringify(finish.body))
assert.deepEqual(finish.body.photo_tracking,tickets)
assert.equal(finish.body.item.dubai_photo_count,20)
assert.equal(finish.body.item.pieces,20)
assert.equal(finish.body.customer.id,customer.id)
assert.ok(!JSON.stringify(finish.body).includes('cargo/' + load.id))
// The first reply was lost. A coworker split this customer's line before
// the phone looked up its receipt again. The upload is still the same batch.
Object.assign(item,{boxes:5,pieces:15})
const again = await send(null,0,normal)
assert.equal(again.body.replayed,true,JSON.stringify(again.body))
assert.deepEqual(again.body.photo_tracking,tickets)
assert.match(again.body.whatsapp_text,/20 پارسێل/)
assert.match(again.body.whatsapp_text,/کۆی ئەم جۆرە لەم بارەدا.*کارتۆن: 5 · دانە: 15/)
assert.doesNotMatch(again.body.whatsapp_text,/دانە: 20/)
assert.ok(again.body.whatsapp_text.includes(tickets[0]))
assert.match(again.body.whatsapp_text,/20 وێنە/)
Object.assign(item,{boxes:0,pieces:20})
assert.equal(booked,1)
assert.equal(notices.length,2,'one new account notification')
const mapped = await handler(new Request('https://fixture.invalid/functions/v1/cargo-loads?view=item&photo_map=1&id='+item.id,{
  headers:{ Authorization:'Bearer fixture' },
}))
const gallery = await mapped.json()
assert.equal(mapped.status,200,JSON.stringify(gallery))
assert.deepEqual(gallery.photo_map.origin,tickets.map((tracking,index)=>({tracking,index,booked:true})))
assert.deepEqual(gallery.photo_map.erbil,[])
const change = { index:19, tracking:tickets[19], before:null, path:'untrusted/path.jpg' }
const edit = async (overrides={}) => {
  const reply = await handler(new Request('https://fixture.invalid/functions/v1/cargo-loads',{
    method:'POST', headers:{Authorization:'Bearer fixture','Content-Type':'application/json'},
    body: JSON.stringify({action:'tag_photos',stage:'origin', item_id:item.id, customer_id:customer.id,
      updated_at:item.updated_at, changes:[change], ...overrides}),
  }))
  return {status:reply.status,body:await reply.json()}
}
await rejected(edit({customer_id:crypto.randomUUID()}),409)
await rejected(edit({updated_at:'stale'}),409)
await rejected(edit({stage:'erbil'}),403)
await rejected(edit({stage:'delivery'}),400)
await rejected(edit({changes:[change,change]}),400)
await rejected(edit({changes:[{...change,index:20}]}),400)
await rejected(edit({changes:[{...change,index:-1}]}),400)
assert.equal(tag,undefined)
assert.equal((await edit()).body.tagged,1)
assert.equal(tag[0].path,item.dubai_photos[19].path,'use only the server-derived path for a valid index')
received=false
const small = await send(null,3,{...normal, photo_total:undefined, photo_batch:undefined,
  pieces:2, photo_tracking:JSON.stringify([tickets[0],tickets[1],tickets[0]])})
assert.equal(small.status,200,JSON.stringify(small.body))
assert.equal(small.body.item.pieces,2)
assert.equal(small.body.item.dubai_photo_count,3)
assert.equal(booked,2)
const identify = async tracking => {
  const reply = await handler(new Request('https://fixture.invalid/functions/v1/cargo-loads', {
    method:'POST', headers:{Authorization:'Bearer fixture','Content-Type':'application/json'},
    body:JSON.stringify({action:'erbil_owner',data:{tracking}}),
  }))
  return {status:reply.status,body:await reply.json()}
}
const checked = []
admin.rpc = async (name, args) => {
  assert.equal(name,'cargo_waybill_owner_v1')
  assert.equal(args.p_actor,staff.id)
  checked.push(args.p_tracking)
  return ok(args.p_tracking === tickets[0] ? {tracking:tickets[0],gc_code:customer.gc_code,customer_label:'Example',load_code:'1',
    item_type:'SHEIN',origin:'dubai',booked:false,path:'private',whatsapp_phone:'private'} : null)
}
await rejected(identify(tickets[0]),403)
staff.role='warehouse_erbil'
await rejected(identify(''),400)
await rejected(identify(['12345']),400)
await rejected(identify('ABC\n123'),400)
assert.equal(checked.length,0)
const known = await identify(' '+tickets[0].toLowerCase()+' ')
assert.equal(known.status,200,JSON.stringify(known.body))
assert.equal(known.body.tracking,tickets[0])
assert.equal(known.body.owner.gc_code,customer.gc_code)
assert.equal(known.body.owner.booked,false)
assert.ok(!JSON.stringify(known.body).includes('private'))
assert.equal((await identify(tickets[1])).body.owner,null)
assert.deepEqual(checked,tickets.slice(0,2))
assert.equal(booked,2)
console.log('PASS Erbil can identify a reviewed Dubai photo without a receipt, photo upload or new quantity')
console.log('PASS exactly-once 20-piece receipt, protected uploads, ordered image numbers, private edits and repeated photo of one piece')
// The same API serves single receipts, the bulk camera and the item dialog.
// No network, directory creations or notifications for an unlinked name.
staff.role='warehouse_uae'
received=false
let splitCalls=0, receipts=0, splitStale=false
const noticeCount=notices.length
const freeName='کۆمپانیای تاقیکردنەوە'
const starter = {...normal, gc_code:undefined, customer_label:freeName, photo_named:1, photo_split:1, boxes:1,
  pieces:1, photo_tracking:JSON.stringify([tickets[0],tickets[1],tickets[0]]),photo_total:undefined,photo_batch:undefined}
const one = {...starter, photo_tracking:undefined, boxes:0, pieces:1, photo_split:undefined}
const live = {...one, photo_pieces:undefined,photo_named:undefined,bulk:1,session:crypto.randomUUID(),
  scan_reason:'missing',scan_decision:'accepted',scan_source:'camera'}
admin.rpc = async (name,a) => {
  if(name==='cargo_photo_expired_v1') return originalRpc(name,a)
  if(name==='cargo_split_units_v1') {
    splitCalls++
    assert.equal(a.p_actor,staff.id)
    assert.equal(a.p_load_id,load.id)
    assert.equal(a.p_item_id,item.id)
    assert.equal(a.p_expected,item.updated_at)
    if(splitStale)return {error:{message:'cargo_split_changed'}}
    return ok({...item,boxes:a.p_boxes,pieces:a.p_pieces,updated_at:'2026-12-30T12:14:00Z'})
  }
  if(name==='cargo_photo_conflict_v1') {
    assert.equal(a.p_customer_id,null)
    return ok(null)
  }
  const args=a.p_args||a
  assert.equal(a.p_actor,staff.id)
  assert.equal(a.p_load_id,load.id)
  assert.equal(args.p_customer_id,null)
  assert.equal(args.p_gc_code,null)
  assert.equal(args.p_label,freeName)
  const row = {...item,directory_customer_id:null,gc_code:null,customer_label:freeName,boxes:args.p_boxes,
    pieces:args.p_pieces,dubai_photos:a.p_photos}
  receipts++
  if(name==='cargo_receive_photo_links_v1'){
    assert.equal(a.p_binding.named_customer,true)
    assert.equal(a.p_binding.photo_split,true)
    assert.equal(a.p_photos.length,3)
    assert.equal(new Set(a.p_tracks).size,2)
    return ok({item:row,replayed:false})
  }
  assert.equal(name,'cargo_receive_reviewed_v1')
  assert.equal(a.p_photos.length,1)
  assert.equal(a.p_boxes,0)
  assert.equal(a.p_pieces,1)
  if (a.p_session) assert.equal(a.p_session,live.session)
  return ok(row)
}
for (const extra of [{photo_named:0},{customer_label:''},{customer_label:customer.gc_code},{customer_label:customer.id},
  {gc_code:customer.gc_code},{label_gc:customer.gc_code},{scan_selected:customer.gc_code},{prealert_ok:1},{photo_split:0},
  {pieces:2},{boxes:3},{stickers:1}]) await rejected(send(null,3,{...starter,...extra}),400)
await rejected(send(null,1,{...live,label_gc:customer.gc_code}),400)
assert.equal(receipts,0)
for (const [fields,count] of [[starter,3],[one,1],[live,1]]) {
  const saved=await send(null,count,fields)
  assert.equal(saved.status,200,JSON.stringify(saved.body))
  assert.equal(saved.body.item.boxes,fields.boxes)
  assert.equal(saved.body.item.pieces,fields.pieces)
  assert.equal(saved.body.item.directory_customer_id,null)
  assert.equal(saved.body.item.gc_code,null)
  assert.equal(saved.body.item.customer_label,freeName)
  assert.equal(saved.body.item.dubai_photo_count,count)
  assert.equal(saved.body.customer,null)
  assert.equal(saved.body.tracking_number,fields.tracking_number)
  if(count===3)assert.deepEqual(saved.body.photo_tracking,JSON.parse(starter.photo_tracking))
}
assert.equal(receipts,3)
assert.equal(notices.length,noticeCount)
console.log('PASS name-only batch, single and live camera keep every photo without a portal notification')

Object.assign(item,{boxes:0,pieces:20})
const split=async (fields={},signed=true)=>{
  const response=await handler(new Request('https://fixture.invalid/functions/v1/cargo-loads',{
    method:'POST',headers:{...(signed?{Authorization:'Bearer fixture'}:{}),'Content-Type':'application/json'},
    body:JSON.stringify({action:'split_units',data:{id:item.id,load_id:load.id,expected_updated_at:item.updated_at,
      boxes:5,pieces:15,actor:crypto.randomUUID(),...fields}}),
  }))
  return {status:response.status,body:await response.json()}
}
async function readCounts(signed=true) {
  const response=await handler(new Request('https://fixture.invalid/functions/v1/cargo-loads?view=item&intake_counts=1&id='+item.id,{
    headers:signed?{Authorization:'Bearer fixture'}:{},
  }))
  return {status:response.status,body:await response.json()}
}
await rejected(readCounts(false),401)
await rejected(split({},false),401)
staff.role='warehouse_erbil'
await rejected(readCounts(),403)
await rejected(split(),403)
staff.role='warehouse_uae'
load.status='shipped'
await rejected(split(),409)
load.status='receiving'
load.origin='china'
await rejected(readCounts(),403)
await rejected(split(),403)
load.origin='dubai'
const currentLine=await readCounts()
assert.equal(currentLine.status,200)
assert.equal(currentLine.body.load.id,load.id)
assert.equal(currentLine.body.load.status,'receiving')
assert.equal(currentLine.body.item.updated_at,item.updated_at)
assert.deepEqual([currentLine.body.item.boxes,currentLine.body.item.pieces],[0,20])
assert.equal(currentLine.body.item.directory_customer_id,customer.id)
assert.doesNotMatch(JSON.stringify(currentLine.body),/dubai_photos|phone|dubai_weight|rate_usd|cargo\//)
// Calling the old editor directly must not bypass the guarded split,
// even if a mismatched legacy line is already in a sealed carton.
received=true
for (const packed of [0,1]) {
  item.packed_parcels=packed
  for (const fields of [{boxes:99},{pieces:22},{boxes:5,pieces:15}]) {
    const response=await handler(new Request('https://fixture.invalid/functions/v1/cargo-loads',{
      method:'POST',headers:{Authorization:'Bearer fixture','Content-Type':'application/json'},
      body:JSON.stringify({action:'update_item',data:{id:item.id,...fields}}),
    }))
    assert.equal(response.status,409)
    assert.equal((await response.json()).code,'split_changed')
  }
}
delete item.packed_parcels
received=false
assert.equal(splitCalls,0)
for(const extra of [{boxes:5.1},{pieces:-1},{pieces:null},{boxes:'5'},{boxes:0,pieces:0}])await rejected(split(extra),400)
for(const extra of [{expected_updated_at:'splitStale'},{pieces:20},{boxes:4}])await rejected(split(extra),409)
for(const key of ['registered_in_erbil','packed_parcels','delivered_at','erbil_arrived_at']){
  item[key]=true
  await rejected(split(),409)
  delete item[key]
}
assert.equal(splitCalls,0)
splitStale=true
assert.equal((await split()).body.code,'split_changed')
splitStale=false
for(const customerInfo of [{},{gc_code:null,directory_customer_id:null,customer_label:freeName}]){
  Object.assign(item,customerInfo)
  const saved=await split()
  assert.equal(saved.status,200,JSON.stringify(saved.body))
  assert.equal(saved.body.item.boxes,5)
  assert.equal(saved.body.item.pieces,15)
  assert.equal(saved.body.item.customer_label,item.customer_label)
  assert.match(saved.body.whatsapp_text,/کۆی ئەم جۆرە لەم بارەدا.*کارتۆن: 5 · دانە: 15/)
  assert.doesNotMatch(saved.body.whatsapp_text,/وەرگیران/)
  assert.ok(!JSON.stringify(saved.body).includes('cargo/'+load.id))
}
assert.equal(splitCalls,3)
assert.equal(notices.length,noticeCount)
console.log('PASS only Dubai actors can split a current unsealed receiving line, preserving totals and refreshing WhatsApp')
