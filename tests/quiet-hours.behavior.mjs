// A customer can ask for no WhatsApp or email during the night. Both functions
// that queue the "received in Dubai" message must then leave it for the end of
// the quiet hours, in Erbil time, and must not hold back a daytime message.
// The real index.ts files run here with Supabase replaced by a few rows:
// nothing reaches the network, the database, Auth or Storage.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const FUNCTIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'supabase', 'functions')
const settings = { SUPABASE_URL: 'https://fixture.invalid', SUPABASE_ANON_KEY: 'public-fixture', SUPABASE_SERVICE_ROLE_KEY: 'service-fixture' }
const customer = { id: 'customer-1', code: 'GC-007', gc_code: 'GC-007', normalized_gc_code: 'GC-007', name: 'Fixture Customer',
  phone: '+9647500000000', phone2: null, whatsapp_phone: null, email: 'customer@fixture.invalid', auth_user_id: 'login-1', is_active: true, preferred_language: 'ckb' }
const receipt = { id: 'receipt-1', gc_code: 'GC-007', gc_code_detected: 'GC-007', batch_code: 'BATCH-1', location: 'Dubai', barcode: null, carton_count: 1,
  weight_actual: 2, received_at: '2026-12-25T10:00:00Z', photos: [], shipment_id: null, directory_customer_id: customer.id, label_metadata: {}, idempotency_key: 'again-1' }

function database(rows, queued) {
  const from = (table) => {
    let written = null
    const answer = (list) => {
      if (written) return { data: list ? [written] : { id: 'new-row', status: 'pending' }, error: null }
      const found = rows[table] || []
      return { data: list ? found : found[0] || null, error: null }
    }
    const query = new Proxy({}, {
      get(_target, step) {
        if (step === 'then') return (resolve) => resolve(answer(true))
        if (step === 'single' || step === 'maybeSingle') return async () => answer(false)
        return (...values) => {
          if (step === 'insert' || step === 'upsert') {
            written = values[0]
            if (table === 'notification_outbox') queued.push(values[0])
          } else if (step === 'update') written = values[0]
          return query
        }
      },
    })
    return query
  }
  return {
    from,
    auth: { getUser: async () => ({ data: { user: { id: 'staff-1' } }, error: null }) },
    rpc: async () => ({ data: null, error: null }),
    storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) },
  }
}

function handler(name, now, client) {
  class Clock extends Date {
    constructor(...values) { super(...(values.length ? values : [now])) }
    static now() { return Date.parse(now) }
  }
  const load = (file, modules) => {
    const module = { exports: {} }
    const code = ts.transpileModule(readFileSync(join(FUNCTIONS, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
    let handle
    runInNewContext(code, {
      module, exports: module.exports, Date: Clock, Request, Response, Headers, URL, File, FormData, crypto: globalThis.crypto, atob, TextDecoder,
      console: { error() {}, log() {}, warn() {}, info() {} },
      Deno: { env: { get: (key) => settings[key] }, serve: (callback) => { handle = callback } },
      require: (id) => {
        if (modules[id]) return modules[id]
        throw Error(`Unexpected import: ${id}`)
      },
    }, { filename: file, timeout: 2000 })
    return { handle, exports: module.exports }
  }
  return load(`${name}/index.ts`, {
    'npm:@supabase/supabase-js@2': { createClient: () => client },
    '../_shared/assured-user.ts': { assuredUser: async (_request, user) => user },
  }).handle
}

async function queue(name, now, quiet) {
  const queued = []
  const client = database({
    staff: [{ id: 'staff-1', full_name: 'Fixture Staff', role: 'admin', branch: 'all', is_active: true }],
    customer_directory: [customer],
    warehouse_receipts: [receipt],
    warehouse_receipt_cartons: [{ id: 'carton-1', carton_index: 1, carton_total: 1, carton_code: 'GC-007-1' }],
    customer_notification_preferences: [{ email_enabled: true, whatsapp_enabled: true, in_app_enabled: true, quiet_hours_start: quiet[0], quiet_hours_end: quiet[1] }],
  }, queued)
  const headers = { Authorization: 'Bearer fixture' }
  let body
  if (name === 'warehouse-notify') {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify({ receipt_id: receipt.id })
  } else {
    // The same receipt sent again: no photo is stored, only the message is queued.
    body = new FormData()
    for (const [key, value] of Object.entries({ customer_code: 'GC-007', location: 'Dubai', idempotency_key: receipt.idempotency_key })) body.set(key, value)
  }
  const response = await handler(name, now, client)(new Request(`https://fixture.invalid/functions/v1/${name}`, { method: 'POST', headers, body }))
  const reply = await response.text()
  assert.ok(response.ok, `${name} answers the request: ${response.status} ${reply}`)
  assert.deepEqual(queued.map((row) => row.channel).sort(), ['email', 'whatsapp'], `${name} queues both messages: ${reply}`)
  assert.equal(new Set(queued.map((row) => row.next_attempt_at)).size, 1, `${name}: both messages wait for the same time`)
  return queued[0].next_attempt_at
}

const NIGHT = ['22:00:00', '08:00:00']
const cases = [
  // [what, now (UTC), quiet hours, earliest time to send (UTC)]. Erbil is UTC+3.
  ['23:30 in a 22:00-08:00 night waits until 08:00 the next morning', '2026-12-25T20:30:00.000Z', NIGHT, '2026-12-26T05:00:00.000Z'],
  ['03:10 in a 22:00-08:00 night waits until 08:00 the same morning', '2026-12-26T00:10:00.000Z', NIGHT, '2026-12-26T05:00:00.000Z'],
  ['exactly 22:00 is already quiet', '2026-12-25T19:00:00.000Z', NIGHT, '2026-12-26T05:00:00.000Z'],
  ['exactly 08:00 is no longer quiet', '2026-12-26T05:00:00.000Z', NIGHT, null],
  ['noon is sent at once', '2026-12-25T09:00:00.000Z', NIGHT, null],
  ['14:00 in a 13:00-15:00 rest waits until 15:00', '2026-12-25T11:00:00.000Z', ['13:00', '15:00'], '2026-12-25T12:00:00.000Z'],
  ['a customer without quiet hours gets it at once', '2026-12-25T23:00:00.000Z', [null, null], null],
]
for (const name of ['warehouse-notify', 'warehouse-receiving']) {
  for (const [what, now, quiet, until] of cases) {
    const at = await queue(name, now, quiet)
    if (!until) assert.equal(at, now, `${name}: ${what}`)
    else {
      const late = Date.parse(at) - Date.parse(until)
      assert.ok(late >= 0 && late < 60000, `${name}: ${what}; it was set for ${at}`)
    }
  }
}
console.log(`✓ ${cases.length} quiet-hour checks passed for each of the two functions that announce a Dubai receipt.`)
