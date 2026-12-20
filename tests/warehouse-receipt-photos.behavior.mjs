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
    let inserted = null
    const builder = {
      select: () => builder, eq: () => builder, or: () => builder, limit: () => builder,
      insert(row) { inserted = row; return builder },
      async maybeSingle() { return { data: { staff: STAFF, customer_directory: CUSTOMER }[table] ?? null, error: null } },
      async single() {
        if (table === 'warehouse_receipts' && inserted) { record.receipts.push(inserted); return { data: null, error: STOP } }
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
          const key = `${bucket}/${path}`
          if (options?.upsert === false && stored.has(key)) return { data: null, error: { message: 'The resource already exists', statusCode: '409' } }
          stored.add(key)
          record.uploads.push(path)
          return { data: { path }, error: null }
        },
        async remove(paths) { for (const path of paths) stored.delete(`${bucket}/${path}`); return { data: [], error: null } },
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

async function receive(names) {
  const record = { uploads: [], receipts: [] }
  const handle = receivingHandler(record)
  const form = new FormData()
  form.set('customer_code', 'GC-007')
  for (const name of names) form.append('photos', new File([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], name, { type: 'image/jpeg' }))
  await handle(new Request('https://fixture.invalid/functions/v1/warehouse-receiving', { method: 'POST', headers: { Authorization: 'Bearer fixture' }, body: form }))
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
