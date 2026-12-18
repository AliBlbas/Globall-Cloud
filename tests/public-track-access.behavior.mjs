import {linkAssurance} from './support/assurance.mjs'
/*
 * Synthetic functional tests for public-track. No credentials, network, Deno,
 * or new dependencies: node tests/public-track-access.behavior.mjs
 * Transpiles the actual handler with the repository's existing TypeScript.
 */
import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'
import ts from 'typescript'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ORIGIN = 'https://globall-cloud.pages.dev'
const ID = '11111111-1111-4111-8111-111111111111'
const TOKEN = 'GC-2026-SYNTHETIC'
const CONTACT = ['customer_name', 'customer_phone', 'customer_email', 'notes', 'customer_user_id', 'directory_customer_id', 'step_photos', 'batch_code']
const MONEY = ['total_amount', 'paid_amount']
const roles = ['super_admin', 'admin', 'accountant', 'finance', 'warehouse', 'warehouse_china', 'warehouse_uae', 'warehouse_erbil', 'operations', 'driver', 'delivery']
const financeRoles = new Set(['super_admin', 'admin', 'accountant', 'finance'])
const fixedBranches = { warehouse_china: 'china', warehouse_uae: 'dubai', warehouse_erbil: 'erbil' }
let state, handler

const shipment = (overrides = {}) => ({
  id: ID, tracking_id: TOKEN, customer_user_id: 'owner', directory_customer_id: 'customer-1',
  customer_name: 'Synthetic Customer', customer_phone: 'synthetic-phone', customer_email: 'synthetic@example.test',
  notes: 'Synthetic private notes', step_photos: { received: ['https://example.test/private-photo'] }, batch_code: 'PRIVATE-BATCH',
  branch: 'erbil', total_amount: 125, paid_amount: 25, status: 'in_transit', current_step_index: 2,
  step_dates: { departed: '2026-01-02T00:00:00Z' }, created_at: '2026-01-01T00:00:00Z',
  origin_key: 'china', dest_key: 'erbil', type: 'air', weight_kg: 8, volume_cbm: 1, items_count: 2,
  eta: '2026-02-01', current_location_label: 'Synthetic public hub', transport_mode: 'air', tracking_updated_at: '2026-01-03',
  ...overrides,
})
const staff = (role, branch = 'all', extra = {}) => ({ id: 'staff-user', role, branch, is_active: true, ...extra })
function reset({ actor = null, staffRow = null, shipments = [shipment()], customers = [], events } = {}) {
  state = {
    actor, queries: [], rateAllowed: true, dbError: null,
    tables: { staff: staffRow ? [staffRow] : [], shipments, customer_directory: customers,
      shipment_tracking_events: events || [
        { id: 'public-event', shipment_id: ID, is_public: true, title: 'Public synthetic update', note: 'Public note', status_key: 'in_transit', photos: ['https://example.test/public-photo'], occurred_at: '2026-01-03' },
        { id: 'private-event', shipment_id: ID, is_public: false, title: 'Private synthetic event', note: 'Never returned', photos: ['https://example.test/private-event-photo'], occurred_at: '2026-01-04' },
        { id: 'unset-event', shipment_id: ID, is_public: null, title: 'Not explicitly public', occurred_at: '2026-01-05' },
        { id: 'other-event', shipment_id: 'other-shipment', is_public: true, title: 'Unrelated event', occurred_at: '2026-01-06' },
      ] },
  }
}
function createClient(_url, key, options) {
  if (key === 'anon-key') return { auth: { getUser: async () => {
    const auth = options?.global?.headers?.Authorization
    return { data: { user: auth === 'Bearer synthetic-session' && state.actor ? { id: state.actor } : null }, error: null }
  } } }
  assert.equal(key, 'service-key')
  return {
    rpc: async (name, args) => {
      assert.equal(name, 'consume_public_message_rate_limit')
      assert.equal(args.p_max_requests, 60)
      assert.equal(args.p_window_seconds, 600)
      assert.match(args.p_key_hash, /^[0-9a-f]{64}$/)
      return { data: state.rateAllowed, error: null }
    },
    from(table) {
      assert.ok(table in state.tables, `Unexpected table ${table}`)
      const log = { table, filters: [], order: null, limit: null, select: null }
      state.queries.push(log)
      let rows = [...state.tables[table]]
      const result = (single = false) => {
        if (state.dbError === table) return { data: null, error: { message: 'Synthetic private database failure' } }
        if (log.order) {
          const [column, ascending] = log.order
          rows.sort((a, b) => String(a[column] || '').localeCompare(String(b[column] || '')) * (ascending ? 1 : -1))
        }
        if (log.limit !== null) rows = rows.slice(0, log.limit)
        const projected = rows.map(row => Object.fromEntries(log.select.split(',').filter(k => k in row).map(k => [k, row[k]])))
        if (single) assert.ok(projected.length <= 1, 'maybeSingle must not silently accept duplicates')
        return { data: single ? projected[0] || null : projected, error: null }
      }
      const query = {
        select(fields) { assert.notEqual(fields, '*'); log.select = fields; return query },
        eq(column, value) { log.filters.push([column, value]); rows = rows.filter(row => row[column] === value); return query },
        or(expression) {
          const alternatives = expression.split(',').map(part => {
            const match = part.match(/^(\w+)\.(eq|ilike)\.(GC-\d{1,6})$/)
            assert.ok(match, `Unexpected OR expression: ${part}`)
            return match.slice(1)
          })
          rows = rows.filter(row => alternatives.some(([column, op, value]) => op === 'eq' ? row[column] === value : String(row[column] || '').toUpperCase() === value))
          return query
        },
        order(column, { ascending }) { log.order = [column, ascending]; return query },
        limit(count) { assert.ok(count > 0 && count <= 50); log.limit = count; return query },
        maybeSingle: async () => result(true),
        then(resolve, reject) { return Promise.resolve().then(() => result()).then(resolve, reject) },
      }
      return query
    },
  }
}
async function call(id = TOKEN, { authenticated = Boolean(state.actor), method = 'GET', origin = ORIGIN } = {}) {
  const headers = { origin }
  if (authenticated) headers.authorization = 'Bearer synthetic-session'
  const response = await handler(new Request(`https://example.test/functions/v1/public-track?id=${encodeURIComponent(id)}`, { method, headers }))
  return { status: response.status, body: response.status === 204 ? null : await response.json(), headers: response.headers }
}
function redacted(body) {
  for (const field of [...CONTACT, ...MONEY, 'branch']) assert.equal(body.shipment[field], null, `${field} must be redacted`)
}
function publicEvents(body) {
  assert.deepEqual(body.events.map(event => event.id), ['public-event'])
  assert.equal(body.events[0].note, 'Public note')
  assert.deepEqual(body.events[0].photos, ['https://example.test/public-photo'])
  assert.ok(!JSON.stringify(body).includes('Never returned'))
  const query = state.queries.find(q => q.table === 'shipment_tracking_events')
  assert.ok(query.filters.some(([column, value]) => column === 'is_public' && value === true))
  assert.ok(query.filters.some(([column, value]) => column === 'shipment_id' && value === body.shipment.id))
  assert.equal(query.limit, 50)
}

await test('public-track actual handler: synthetic authorization contracts', async t => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'gc-public-track-access-'))
  const saved = { Deno: globalThis.Deno, mock: globalThis.__publicTrackTest, fetch: globalThis.fetch, crypto: globalThis.crypto, consoleError: console.error }
  try {
    globalThis.crypto ??= webcrypto
    globalThis.fetch = () => { throw new Error('Network forbidden by synthetic tests') }
    globalThis.__publicTrackTest = { createClient }
    globalThis.Deno = {
      env: { get: name => ({ SUPABASE_URL: 'https://example.test', SUPABASE_ANON_KEY: 'anon-key', SUPABASE_SERVICE_ROLE_KEY: 'service-key' })[name] },
      serve: fn => { handler = fn },
    }
    console.error = () => {} // Exercise masked failures without printing fake errors.
    const source = fs.readFileSync(path.join(ROOT, 'supabase/functions/public-track/index.ts'), 'utf8')
    const compiled = ts.transpileModule(source, { reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } })
    assert.deepEqual(compiled.diagnostics, [])
    const js = linkAssurance(compiled.outputText).replace(/import \{ createClient \} from 'npm:@supabase\/supabase-js@2';?/, 'const { createClient } = globalThis.__publicTrackTest;')
    assert.ok(!js.includes('npm:@supabase'))
    const modulePath = path.join(out, 'public-track.mjs')
    fs.writeFileSync(modulePath, js)
    await import(pathToFileURL(modulePath).href)
    assert.equal(typeof handler, 'function')

    await t.test('opaque tracking token and UUID preserve guest public response', async () => {
      for (const id of [TOKEN, ID]) {
        reset()
        const r = await call(id)
        assert.equal(r.status, 200)
        assert.equal(r.body.tracking_key, id === ID ? 'shipment_id' : 'tracking_id')
        assert.equal(r.body.matching_shipments_count, 1)
        assert.equal(r.body.customer_code, null)
        assert.equal(r.body.shipment.current_location_label, 'Synthetic public hub')
        assert.deepEqual(r.body.shipment.step_dates, shipment().step_dates)
        redacted(r.body)
        publicEvents(r.body)
        assert.equal(r.headers.get('cache-control'), 'no-store')
      }
    })
    await t.test('guest GC code requires login before directory/shipment lookup', async () => {
      reset()
      const r = await call('GC-1005')
      assert.equal(r.status, 401)
      assert.equal(r.body.code, 'login_required')
      assert.deepEqual(state.queries, [])
    })
    await t.test('unrecognized and inactive staff get no staff privileges', async () => {
      for (const row of [staff('unrecognized'), staff('ADMIN'), staff('admin', 'all', { is_active: false })]) {
        reset({ actor: 'staff-user', staffRow: row, customers: [{ id: 'customer-1', gc_code: 'GC-1005', code: 'GC-1005' }] })
        let r = await call()
        assert.equal(r.status, 200)
        redacted(r.body)
        publicEvents(r.body)
        r = await call('GC-1005')
        assert.equal(r.status, 404)
        assert.ok(!state.queries.some(q => q.table === 'shipments' && q.filters.some(([k]) => k === 'directory_customer_id')))
      }
    })
    await t.test('all canonical roles retain in-scope contact and operational fields; only finance roles get money', async () => {
      for (const role of roles) {
        const branch = fixedBranches[role] || 'erbil'
        reset({ actor: 'staff-user', staffRow: staff(role), shipments: [shipment({ branch })] })
        const r = await call()
        assert.equal(r.status, 200, role)
        for (const field of CONTACT) assert.deepEqual(r.body.shipment[field], shipment()[field], `${role}/${field}`)
        assert.equal(r.body.shipment.branch, branch)
        for (const field of MONEY) assert.equal(r.body.shipment[field], financeRoles.has(role) ? shipment()[field] : null, `${role}/${field}`)
        publicEvents(r.body)
      }
    })
    await t.test('fixed warehouses ignore spoofable or missing row branch', async () => {
      for (const role of Object.keys(fixedBranches)) for (const branch of ['all', null, 'erbil', 'dubai', 'china']) {
        reset({ actor: 'staff-user', staffRow: staff(role, branch), shipments: [shipment({ branch: 'outside' })] })
        const r = await call()
        assert.equal(r.status, 200)
        redacted(r.body)
        publicEvents(r.body)
      }
    })
    await t.test('generic branch-limited roles fall back to public for other/missing branches', async () => {
      for (const role of ['warehouse', 'operations', 'driver', 'delivery']) for (const branch of ['dubai', null, '', 'all', 'ERBIL']) {
        reset({ actor: 'staff-user', staffRow: staff(role, '  ＥＲＢＩＬ  '), shipments: [shipment({ branch })] })
        const r = await call()
        assert.equal(r.status, 200)
        redacted(r.body)
        publicEvents(r.body)
      }
    })
    await t.test('generic roles without a branch limit retain broad read flows including branchless shipments', async () => {
      for (const role of ['warehouse', 'operations', 'driver', 'delivery']) for (const branch of ['all', null, '']) {
        reset({ actor: 'staff-user', staffRow: staff(role, branch), shipments: [shipment({ branch: null })] })
        const r = await call()
        assert.equal(r.status, 200)
        assert.equal(r.body.shipment.customer_phone, shipment().customer_phone)
        assert.equal(r.body.shipment.total_amount, null)
        publicEvents(r.body)
      }
    })
    await t.test('finance roles ignore staff branch and retain financial/contact reads', async () => {
      for (const role of financeRoles) for (const branch of ['dubai', null]) {
        reset({ actor: 'staff-user', staffRow: staff(role, 'china'), shipments: [shipment({ branch })] })
        const r = await call()
        assert.equal(r.body.shipment.total_amount, 125)
        assert.equal(r.body.shipment.customer_phone, shipment().customer_phone)
        publicEvents(r.body)
      }
    })
    await t.test('GC staff lookup scopes before latest selection, bounded window and count', async () => {
      const own = shipment({ id: 'scoped-shipment', created_at: '2025-01-01', status: 'in_transit' })
      const others = Array.from({ length: 55 }, (_, i) => shipment({ id: `other-${i}`, branch: 'dubai', created_at: '2026-01-01' }))
      reset({ actor: 'staff-user', staffRow: staff('warehouse_erbil', 'dubai'), shipments: [...others, own], customers: [{ id: 'customer-1', gc_code: 'GC-1005' }] })
      const r = await call(' gc 1005 ')
      assert.equal(r.status, 200)
      assert.equal(r.body.tracking_key, 'customer_code')
      assert.equal(r.body.customer_code, 'GC-1005')
      assert.equal(r.body.shipment.id, 'scoped-shipment')
      assert.equal(r.body.matching_shipments_count, 1)
      assert.equal(r.body.shipment.total_amount, null)
      const q = state.queries.find(q => q.table === 'shipments')
      assert.ok(q.filters.some(([column, value]) => column === 'branch' && value === 'erbil'))
      assert.equal(q.limit, 50)
    })
    await t.test('out-of-branch GC code is indistinguishable from missing code', async () => {
      for (const rows of [[shipment({ branch: 'dubai' })], [shipment({ branch: null })], []]) {
        reset({ actor: 'staff-user', staffRow: staff('operations', 'erbil'), shipments: rows, customers: [{ id: 'customer-1', gc_code: 'GC-1005' }] })
        const r = await call('GC-1005')
        assert.deepEqual(r.body, { error: 'Shipment not found', tracking_key: 'customer_code' })
        assert.equal(r.status, 404)
        assert.ok(!state.queries.some(q => q.table === 'shipment_tracking_events'))
      }
    })
    await t.test('latest active selection and matching count preserved for unrestricted staff', async () => {
      reset({ actor: 'staff-user', staffRow: staff('accountant', 'china'), customers: [{ id: 'customer-1', code: 'gc-1005' }], shipments: [
        shipment({ id: 'delivered-new', status: 'delivered', created_at: '2026-03-01', branch: null }),
        shipment({ id: 'active-old', created_at: '2026-01-01', branch: 'dubai' }),
        shipment({ id: 'active-new', created_at: '2026-02-01', branch: 'erbil' }),
      ] })
      const r = await call('GC-1005')
      assert.equal(r.status, 200)
      assert.equal(r.body.shipment.id, 'active-new')
      assert.equal(r.body.matching_shipments_count, 3)
      assert.equal(r.body.shipment.total_amount, 125)
    })
    await t.test('direct auth owner and active directory owner retain private shipment fields, not private events', async () => {
      for (const customers of [[], [{ id: 'customer-1', auth_user_id: 'directory-owner', gc_code: 'GC-1005', is_active: true }]]) {
        reset({ actor: customers.length ? 'directory-owner' : 'owner', customers })
        const r = await call()
        assert.equal(r.status, 200)
        for (const field of [...CONTACT, ...MONEY]) assert.deepEqual(r.body.shipment[field], shipment()[field])
        assert.equal(r.body.shipment.branch, null)
        publicEvents(r.body)
      }
    })
    await t.test('customer GC ownership, active account and non-owner public-token contract preserved', async () => {
      const customers = [{ id: 'customer-1', auth_user_id: 'directory-owner', gc_code: 'GC-1005', is_active: true }]
      reset({ actor: 'directory-owner', customers })
      let r = await call('GC-1005')
      assert.equal(r.status, 200)
      assert.equal(r.body.shipment.total_amount, 125)
      publicEvents(r.body)
      r = await call('GC-1006')
      assert.equal(r.status, 404)
      for (const actor of ['non-owner', 'directory-owner']) {
        reset({ actor, customers: customers.map(c => ({ ...c, is_active: false })) })
        r = await call('GC-1005')
        assert.equal(r.status, 404)
        r = await call()
        assert.equal(r.status, 200)
        redacted(r.body)
      }
    })
    await t.test('dual staff/customer ownership is independent of branch and finance role', async () => {
      const customers = [{ id: 'customer-1', auth_user_id: 'staff-user', gc_code: 'GC-1005', is_active: true }]
      for (const role of ['warehouse_china', 'unrecognized']) for (const id of [TOKEN, 'GC-1005']) {
        reset({ actor: 'staff-user', staffRow: staff(role), customers })
        const r = await call(id)
        assert.equal(r.status, 200)
        assert.equal(r.body.shipment.total_amount, 125)
        assert.equal(r.body.shipment.customer_phone, shipment().customer_phone)
        assert.equal(r.body.shipment.branch, null)
        publicEvents(r.body)
      }
      reset({ actor: 'staff-user', staffRow: staff('warehouse_china'), shipments: [shipment({ customer_user_id: 'staff-user' })] })
      const r = await call()
      assert.equal(r.body.shipment.total_amount, 125)
      publicEvents(r.body)
    })
    await t.test('validation, methods, CORS, rate limit and masked errors preserved', async () => {
      reset()
      assert.equal((await call('')).status, 400)
      assert.equal((await call('x'.repeat(129))).status, 400)
      assert.equal((await call('missing-token')).status, 404)
      assert.equal((await call(TOKEN, { method: 'POST' })).status, 405)
      assert.equal((await call(TOKEN, { method: 'OPTIONS' })).status, 204)
      assert.equal((await call(TOKEN, { origin: 'https://other.example.test' })).status, 403)
      state.rateAllowed = false
      assert.equal((await call()).status, 429)
      state.rateAllowed = true
      for (const table of ['shipments', 'shipment_tracking_events', 'staff', 'customer_directory']) {
        reset({ actor: 'staff-user', staffRow: staff('admin') })
        state.dbError = table
        const r = await call()
        assert.equal(r.status, 500, table)
        assert.deepEqual(r.body, { error: 'Internal server error' })
      }
    })
  } finally {
    globalThis.Deno = saved.Deno
    globalThis.__publicTrackTest = saved.mock
    globalThis.fetch = saved.fetch
    if (!saved.crypto) delete globalThis.crypto
    console.error = saved.consoleError
    fs.rmSync(out, { recursive: true, force: true })
  }
})
