// Runs the real warehouse-receiving handler and media helper with synthetic data.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import { fixtures } from './support/supabase-client-stub.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'globall-warehouse-pilot-'))
const stubUrl = new URL('./support/supabase-client-stub.mjs', import.meta.url).href
const env = { SUPABASE_URL:'https://mock.invalid', SUPABASE_ANON_KEY:'anon-key', SUPABASE_SERVICE_ROLE_KEY:'service-key' }
let handler
globalThis.Deno = { env:{ get:k => env[k] }, serve:fn => { handler = fn } }
globalThis.fetch = async () => { throw new Error('Pilot must never call an external service') }
globalThis.__token = 'warehouse-test-staff'

const ctx = {
  window:{}, File, Blob, setTimeout, clearTimeout,
  createImageBitmap:async () => ({ width:1600, height:1000, close(){} }),
  document:{ createElement:() => ({ getContext:() => ({ fillRect(){}, drawImage(){} }),
    toBlob:cb => cb(new Blob(['synthetic image proof'], { type:'image/jpeg' })) }) },
}
vm.runInNewContext(fs.readFileSync(path.join(root, 'gc-media-20261214.js'), 'utf8'), ctx)
const files = await ctx.window.gcMedia.shrinkAll([
  new File([Buffer.alloc(300000)], 'label.png', { type:'image/png' }),
  new File([Buffer.alloc(300000)], 'label.webp', { type:'image/webp' }),
])
assert.deepEqual(Array.from(files, f => f.name), ['label.jpg', 'label.jpg'])

function reset() {
  for (const k of Object.keys(fixtures)) delete fixtures[k]
  Object.assign(fixtures, {
    staff:[{ id:'warehouse-test-staff', role:'warehouse_erbil', branch:'erbil', is_active:true }],
    customer_directory:[{ id:'pilot-customer', gc_code:'GC-PILOT', name:'Synthetic pilot only' }],
    shipments:[{ id:'pilot-shipment', directory_customer_id:'pilot-customer', customer_gc_code:'GC-PILOT', status:'in_transit', external_reference:'PILOT-ONLY-01' }],
    warehouse_receipts:[], warehouse_receipt_cartons:[], __uploads:[],
    __persistTables:['warehouse_receipts','warehouse_receipt_cartons'],
    __enforceUniqueUploads:true,
  })
  const packages = new Map()
  const movements = new Set()
  fixtures.__rpcResults = {
    upsert_shipment_package: args => {
      const key = args.p_package_code
      if (!packages.has(key)) packages.set(key, 'package-' + (packages.size + 1))
      return { id:packages.get(key) }
    },
    record_warehouse_movement: args => {
      movements.add(args.p_idempotency_key)
      return { ok:true }
    },
  }
  return { packages, movements }
}

async function submit() {
  const form = new FormData()
  for (const [k,v] of Object.entries({
    customer_code:'GC-PILOT', location:'Erbil', batch_code:'PILOT-ONLY-01',
    total_packages:'2', gross_weight_kg:'12', idempotency_key:'pilot-no-production-01',
  })) form.set(k,v)
  for (const f of files) form.append('photos', f)
  const response = await handler(new Request('https://mock.invalid/functions/v1/warehouse-receiving', {
    method:'POST', headers:{ Authorization:'Bearer fixture-only' }, body:form,
  }))
  return { status:response.status, body:await response.json() }
}

try {
  const source = fs.readFileSync(path.join(root, 'supabase/functions/warehouse-receiving/index.ts'), 'utf8')
  const js = ts.transpileModule(source, { compilerOptions:{ target:'ES2022', module:'ES2022' } }).outputText
    .replace(/from ['"]npm:@supabase\/supabase-js@2['"]/, 'from ' + JSON.stringify(stubUrl))
  assert.notEqual(js.indexOf(stubUrl), -1)
  const file = path.join(folder, 'warehouse.mjs')
  fs.writeFileSync(file, js)
  await import(pathToFileURL(file).href)

  const states = reset()
  const first = await submit()
  assert.equal(first.status, 200, JSON.stringify(first.body))
  assert.equal(first.body.duplicate, false)
  assert.equal(first.body.receipt.photos.length, 2)
  assert.equal(first.body.receipt.cartons.length, 2)
  assert.equal(first.body.chain.shipment_id, 'pilot-shipment')
  assert.equal(first.body.chain.cartons_linked, 2)
  assert.equal(new Set(fixtures.__uploads.map(x => x.path)).size, 2)
  assert.equal(fixtures.warehouse_receipts.length, 1)
  assert.equal(fixtures.warehouse_receipt_cartons.length, 2)
  assert.deepEqual(fixtures.warehouse_receipt_cartons.map(x => x.package_id), ['package-1','package-2'])
  assert.ok(fixtures.__rpc.filter(x => x.name === 'upsert_shipment_package').every(x => x.args.p_weight_kg === null))
  assert.equal(states.movements.size, 2)
  console.log('PASS compressed duplicate filenames: two private photos, two cartons, one linked shipment')

  const retry = await submit()
  assert.equal(retry.status, 200, JSON.stringify(retry.body))
  assert.equal(retry.body.duplicate, true)
  assert.equal(retry.body.receipt.id, first.body.receipt.id)
  assert.equal(fixtures.warehouse_receipts.length, 1)
  assert.equal(fixtures.warehouse_receipt_cartons.length, 2)
  assert.equal(fixtures.__uploads.length, 2)
  assert.equal(states.packages.size, 2)
  assert.equal(states.movements.size, 2)
  console.log('PASS retry preserves one receipt and two photo uploads; simulated RPC effects are deduplicated')

  reset()
  fixtures.__failUploadAt = 2
  const partial = await submit()
  assert.equal(partial.status, 500, JSON.stringify(partial.body))
  assert.equal(fixtures.warehouse_receipts.length, 0)
  assert.equal(fixtures.warehouse_receipt_cartons.length, 0)
  assert.deepEqual(fixtures.__removed, [fixtures.__uploads[0].path])
  console.log('PASS second photo fails: first storage object is cleaned up and no receipt is recorded')
} finally {
  fs.rmSync(folder, { recursive:true, force:true })
}
