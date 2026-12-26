// Warehouse staff send several photos with one receipt. Phones and the
// on-device compressor often give every photo the same file name (image.jpg),
// and the storage-safe name turns any Kurdish or Arabic name into "_.jpg".
// Storage refuses a second file at the same path (upsert: false), so each
// photo needs its own path or the whole receipt fails.
// The real warehouse-receiving index.ts runs here with Supabase stubbed out:
// nothing reaches the network, the database, Auth or Storage.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const SOURCE = join(dirname(fileURLToPath(import.meta.url)), '..', 'supabase', 'functions', 'warehouse-receiving', 'index.ts')
const settings = { SUPABASE_URL: 'https://fixture.invalid', SUPABASE_ANON_KEY: 'public-fixture', SUPABASE_SERVICE_ROLE_KEY: 'service-fixture' }
const STAFF = { id: 'staff-1', full_name: 'Fixture Staff', role: 'admin', branch: 'all', is_active: true }
const CUSTOMER = { id: 'customer-1', code: 'GC-007', gc_code: 'GC-007', normalized_gc_code: 'GC-007', name: 'Fixture Customer', phone: null, phone2: null, whatsapp_phone: null, email: null, auth_user_id: null, preferred_language: 'ckb' }
// The receipt row is the step after the photos. Refusing it stops the request
// there, and the function then removes the photos it stored.
const STOP = { message: 'fixture: stop once the receipt row is requested' }

function supabaseFixture(record) {
  const stored = new Set()
  const query = (table) => {
    let inserted = null, filter = null, value = null
    const builder = {
      select: () => builder, or: () => builder, limit: () => builder, order: () => builder,
      eq(column, input) { filter = column; value = input; return builder },
      contains(_column, input) { filter = 'metadata'; value = Object.values(input)[0]; return builder },
      then(resolve) {
        assert.equal(table, 'warehouse_receipts')
        record.queries.push(value)
        resolve({data: record.matches || [], error: null})
      },
      insert(row) { inserted = row; return builder },
      async maybeSingle() {
        if (table === 'staff') return { data: record.staff || STAFF, error:null }
        const key = table === 'customer_directory' ? 'directory' : filter
        record.lookups.push(key)
        record.inFlight++
        record.peak = Math.max(record.peak, record.inFlight)
        await new Promise(resolve => setImmediate(resolve))
        record.inFlight--
        if (key === record.fail) return { data:null, error:{ message:'Read failed' } }
        if (key === 'directory') return { data: CUSTOMER, error:null }
        if (key === 'barcode') {
          record.barcode = value
          return { data:record.duplicate, error:null }
        }
        assert.equal(key, 'idempotency_key')
        return { data:record.replay, error:null }
      },
      async single() {
        if (table === 'warehouse_receipts' && inserted) { record.receipts.push(inserted); return { data: null, error: record.conflict || STOP } }
        throw Error(`Unexpected single() on ${table}`)
      },
    }
    return builder
  }
  return {
    auth: { async getUser() { return { data: { user: { id: STAFF.id } }, error: null } } },
    from: query,
    storage: {
      from: (bucket) => ({
        async upload(path, _file, options) {
          assert.equal(record.inFlight, 0, 'all reads must complete before upload')
          const key = `${bucket}/${path}`
          if (options?.upsert === false && stored.has(key)) return { data: null, error: { message: 'The resource already exists', statusCode: '409' } }
          stored.add(key)
          record.uploads.push(path)
          return { data: { path }, error: null }
        },
        async remove(paths) {
          for (const path of paths) {
            assert.ok(stored.delete(`${bucket}/${path}`))
            record.removed.push(path)
          }
          return { data: [], error: null }
        },
      }),
    },
  }
}

function receivingHandler(record) {
  let handle
  const code = ts.transpileModule(readFileSync(SOURCE, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  runInNewContext(code, {
    exports: {}, Request, Response, Headers, URL, File, FormData, crypto: globalThis.crypto,
    console: { error() {}, log() {}, warn() {} },
    Deno: { env: { get: (name) => settings[name] }, serve: (handler) => { handle = handler } },
    require(id) {
      if (id === 'npm:@supabase/supabase-js@2') return { createClient: () => supabaseFixture(record) }
      throw Error(`Unexpected import: ${id}`)
    },
  }, { filename: 'warehouse-receiving/index.ts', timeout: 2000 })
  assert.equal(typeof handle, 'function', 'warehouse-receiving registers a request handler')
  return handle
}

async function receive(names, fields = {}, options = {}) {
  const record = { uploads: [], removed: [], receipts: [], lookups: [], inFlight:0, peak:0, ...options }
  const handle = receivingHandler(record)
  const form = new FormData()
  form.set('customer_code', 'GC-007')
  for (const [key, value] of Object.entries(fields)) form.set(key, value)
  for (const name of names) form.append('photos', new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], name, { type: 'image/jpeg' }))
  record.response = await handle(new Request('https://fixture.invalid/functions/v1/warehouse-receiving', { method: 'POST', headers: { Authorization: 'Bearer fixture' }, body: form }))
  return record
}

const cases = [
  ['two compressed camera photos named image.jpg', ['image.jpg', 'image.jpg']],
  ['two Kurdish names that both become _.jpg', ['وێنەی یەکەم.jpg', 'وێنەی دووەم.jpg']],
  ['a single photo', ['carton.jpg']],
]
for (const [label, names] of cases) {
  const { uploads, receipts } = await receive(names)
  assert.equal(receipts.length, 1, `${label}: every photo is stored and the receipt is saved`)
  assert.equal(new Set(receipts[0].photos).size, names.length, `${label}: each photo keeps its own storage path`)
  // Copy out of the function's realm so only the values are compared.
  assert.deepEqual([...receipts[0].photos], uploads, `${label}: the receipt lists the photos that were stored`)
}
console.log(`✓ ${cases.length} warehouse receipt photo checks passed: photos with the same name are all kept.`)

const localLabel=await receive(['waybill.jpg'],{tracking_number:'ldel-'+'1'.repeat(42)});
assert.ok(localLabel.response.status>=400);
assert.deepEqual(localLabel.uploads,[]);
assert.deepEqual(localLabel.receipts,[]);
console.log('✓ local delivery label cannot become a warehouse receipt.');
const one = ['waybill.jpg']
const fields = { tracking_number: ' ｊｔｅ 300500000001 ', label_capture_method: 'camera_barcode', scan_type: 'barcode' }
const tracking = 'JTE300500000001'
const winner = {id:'private-branch-id', batch_code:'private-batch', gc_code:'GC-007', location:'Dubai', barcode:tracking}
const uniqueError = {code:'23505', message:'duplicate key value violates unique constraint "warehouse_receipts_waybill_uidx"'}
const collision = await receive(one, fields, { conflict:uniqueError })
assert.equal(collision.peak, 3)
assert.deepEqual(collision.lookups.sort(), ['barcode','directory','idempotency_key'])
assert.equal(collision.barcode, tracking)
assert.equal(collision.receipts[0].barcode, tracking)
assert.equal(collision.receipts[0].label_metadata.tracking_number, tracking)
assert.equal(collision.receipts[0].label_metadata.source, 'warehouse_receiving')
assert.equal(collision.receipts[0].label_capture_method, 'barcode', 'old clients remain compatible')
assert.deepEqual(collision.removed, collision.uploads, 'clean up only files from this attempt')
assert.equal(collision.uploads.length, 1)
const existing = await receive(one, fields, {duplicate:winner})
assert.deepEqual(existing.uploads, [])
assert.deepEqual(existing.receipts, [])
for (const test of [collision, existing]) {
  assert.equal(test.response.status,409)
  assert.deepEqual(await test.response.json(),{code:'TRACKING_ALREADY_RECEIVED',error:'Tracking number already received.'})
  assert.equal(test.response.headers.get('cache-control'),'no-store')
}
const otherConstraint = await receive(one, fields, {conflict:{code:'23505',message:'warehouse_receipts_batch_code_key'}})
assert.equal(otherConstraint.response.status,500, 'a different constraint is not a receipt match')
for (const method of ['manual','barcode','ocr','import']) {
  const r = await receive(one, {...fields,label_capture_method:method})
  assert.equal(r.receipts[0].label_capture_method,method)
}
for (const fail of ['barcode','directory','idempotency_key']) {
  const r = await receive(one, fields, {fail})
  assert.equal(r.response.status,500)
  assert.deepEqual(r.receipts, [])
  assert.deepEqual(r.uploads, [])
}
const warehouse = {...STAFF,role:'warehouse_china',branch:'china'}
const denied = await receive(one, fields, {staff:warehouse})
assert.equal(denied.response.status,403)
assert.deepEqual(denied.lookups, [], 'the warehouse check precedes all reads')
for (const [replay,status] of [[{...winner,location:'China'},403],[{...winner,barcode:'OTHER-01'},400],
  [{...winner,directory_customer_id:'different'},400],[{...winner,gc_code:'GC-888'},400],[{...winner,gc_code:null},400]]) {
  const r = await receive(one, fields, {replay})
  assert.equal(r.response.status,status)
  assert.deepEqual(r.receipts, [])
  assert.deepEqual(r.uploads, [])
}
const read = {staff:warehouse,queries:[],matches:[winner,{...winner,id:'permitted',location:'China'}]}
const handler = receivingHandler(read)
const endpoint = 'https://fixture.invalid/functions/v1/warehouse-receiving'
const lookup = suffix => handler(new Request(endpoint+'?tracking_number='+encodeURIComponent(suffix), { headers: { Authorization: 'Bearer fixture' } }))
const res = await lookup(fields.tracking_number)
assert.equal(res.status,200)
assert.deepEqual(read.queries,[tracking,tracking,tracking])
assert.deepEqual((await res.json()).items.map(x => x.id),['permitted'], 'lookup deduplicates and hides other branches')
assert.equal((await lookup('BAD\\CODE')).status,400)
for (const [origin, expected] of [['https://globallcloud.com','600'],['https://globall-cloud.pages.dev','600'],['https://other.invalid',null]]) {
  const response = await handler(new Request(endpoint,{method:'OPTIONS',headers:{origin}}))
  assert.equal(response.headers.get('access-control-max-age'),expected)
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.equal(response.headers.get('vary'),'Origin')
}
console.log('✓ Warehouse intake overlaps three independent reads, preserves branch checks and reports simultaneous scan conflicts without receipt details.')
