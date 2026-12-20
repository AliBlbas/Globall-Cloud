// Behaviour of the staff-data-health Edge Function, which the Staff Console's
// system-status card calls on each overview. The function's real index.ts runs
// against an in-memory Supabase (tests/support/timed-supabase-stub.mjs):
// nothing reaches the network, the database or Auth.
// Auth, with the shared second-factor check, answers before any staff data is
// read. After that the staff row and the counts are read together: a call takes
// as long as its longest chain of reads that wait for each other.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import { linkAssurance } from './support/assurance.mjs'
import { world } from './support/timed-supabase-stub.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const STUB_URL = pathToFileURL(path.join(ROOT, 'tests/support/timed-supabase-stub.mjs')).href
const env = { SUPABASE_URL: 'https://fixture.invalid', SUPABASE_ANON_KEY: 'public-fixture', SUPABASE_SERVICE_ROLE_KEY: 'service-fixture' }

let handler
globalThis.Deno = { env: { get: (name) => env[name] }, serve: (fn) => { handler = fn } }
const source = fs.readFileSync(path.join(ROOT, 'supabase/functions/staff-data-health/index.ts'), 'utf8')
const compiled = ts.transpileModule(source, { reportDiagnostics: true, compilerOptions: { target: 'ES2022', module: 'ES2022' } })
if (compiled.diagnostics?.length) throw new Error('staff-data-health syntax: ' + compiled.diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('; '))
const linked = linkAssurance(compiled.outputText.replace(/from ['"]npm:@supabase\/supabase-js@2['"]/, `from '${STUB_URL}'`))
assert.ok(linked.includes(STUB_URL), 'staff-data-health imports supabase-js, which the test replaces')
assert.ok(!linked.includes('../_shared/assured-user.ts'), 'the real shared second-factor check is linked in')
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gc-staff-data-health-')), 'staff-data-health.mjs')
fs.writeFileSync(file, linked)
await import(pathToFileURL(file).href)
assert.equal(typeof handler, 'function', 'staff-data-health registers a request handler')

// ---- people and tokens
const b64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const jwt = (claims) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(claims)}.fixture-signature`
const ADMIN = '11111111-1111-4111-8111-111111111111'
const ERBIL = '33333333-3333-4333-8333-333333333333'
const RETIRED = '44444444-4444-4444-8444-444444444444'
const CUSTOMER = '55555555-5555-4555-8555-555555555555'
const SECURED = '66666666-6666-4666-8666-666666666666'
const person = (id, role, branch, is_active = true) => ({ id, full_name: `${role} person`, role, branch, is_active })
world.tables.staff = [person(ADMIN, 'super_admin', 'all'), person(ERBIL, 'warehouse_erbil', null), person(RETIRED, 'operations', 'all', false), person(SECURED, 'admin', 'all')]
const token = {
  admin: jwt({ sub: ADMIN, role: 'authenticated', aal: 'aal1' }),
  erbil: jwt({ sub: ERBIL, role: 'authenticated', aal: 'aal1' }),
  retired: jwt({ sub: RETIRED, role: 'authenticated', aal: 'aal1' }),
  customer: jwt({ sub: CUSTOMER, role: 'authenticated', aal: 'aal1' }),
  // Says it is the admin, but Auth answers with the Erbil user: only Auth's answer counts.
  claimsAdmin: jwt({ sub: ADMIN, role: 'authenticated', aal: 'aal1', session_id: 'auth-says-erbil' }),
  // Says it is the admin, but Auth refuses it.
  refused: jwt({ sub: ADMIN, role: 'authenticated', aal: 'aal1', session_id: 'refused' }),
  // A user with a verified second factor: signed in with the password only, then also with the code.
  securedPasswordOnly: jwt({ sub: SECURED, role: 'authenticated', aal: 'aal1' }),
  securedWithCode: jwt({ sub: SECURED, role: 'authenticated', aal: 'aal2' }),
}
const secured = { id: SECURED, factors: [{ status: 'verified', factor_type: 'totp' }] }
world.users = {
  [token.admin]: ADMIN, [token.erbil]: ERBIL, [token.retired]: RETIRED, [token.customer]: CUSTOMER,
  [token.claimsAdmin]: ERBIL, [token.securedPasswordOnly]: secured, [token.securedWithCode]: secured,
}

// ---- the counts, as the real database function answers: only for an active staff member
const countsFor = ({ p_actor }) => {
  const who = world.tables.staff.find((row) => row.id === p_actor && row.is_active)
  if (!who) return { data: null, error: { message: 'gc_forbidden' } }
  return { data: { quality: { shipments: 3, for: p_actor }, workflow: { shipments_on_hold: 1, for: p_actor } }, error: null }
}
world.rpcs.gc_operational_counts = countsFor
const COUNTS = 'rpc:gc_operational_counts'

// ---- helpers
async function call(who, method = 'GET') {
  const headers = { origin: 'https://globallcloud.com' }
  if (who) headers.Authorization = `Bearer ${who}`
  const response = await handler(new Request('https://fixture.invalid/functions/v1/staff-data-health', { method, headers }))
  return { status: response.status, body: await response.json() }
}
const trail = () => world.log.join(' | ')
function at(entry) {
  const index = world.log.findIndex((line) => line.startsWith(entry))
  assert.ok(index >= 0, `"${entry}" happened: ${trail()}`)
  return index
}
const count = (prefix) => world.log.filter((line) => line.startsWith(prefix)).length
const dataReads = () => count('start staff') + count(`start ${COUNTS}`)
const settle = () => new Promise((resolve) => setTimeout(resolve, 60))

const unhandled = []
process.on('unhandledRejection', (reason) => { unhandled.push(reason) })
const failed = []
let passed = 0
async function check(name, run) {
  world.log.length = 0
  world.delays = {}
  world.errors = {}
  world.failures = {}
  world.rpcs.gc_operational_counts = countsFor
  try { await run(); passed++ } catch (error) { failed.push(name); console.log(`FAIL ${name}\n  ${String(error.message).split('\n').join('\n  ')}`) }
}

// ---- order of the reads
await check('Auth answers before any staff data is read', async () => {
  world.delays = { auth: 40, staff: 20, [COUNTS]: 20 }
  const r = await call(token.admin)
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.ok(at('end auth') < at(`start staff id=${ADMIN}`), `the staff row waits for Auth: ${trail()}`)
  assert.ok(at('end auth') < at(`start ${COUNTS} p_actor=${ADMIN}`), `the counts wait for Auth: ${trail()}`)
})

await check('the staff row and the counts are read together, once each', async () => {
  world.delays = { staff: 40, [COUNTS]: 40 }
  const r = await call(token.admin)
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.ok(at(`start ${COUNTS} p_actor=${ADMIN}`) < at(`end staff id=${ADMIN}`), `the counts do not wait for the staff row: ${trail()}`)
  assert.equal(count('start staff'), 1, trail())
  assert.equal(count(`start ${COUNTS}`), 1, trail())
})

// ---- what the caller gets
await check('an active staff member gets their profile and the counts', async () => {
  const r = await call(token.admin)
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal(r.body.ok, true)
  assert.deepEqual(r.body.staff, person(ADMIN, 'super_admin', 'all'))
  assert.deepEqual(r.body.quality, { shipments: 3, for: ADMIN })
  assert.deepEqual(r.body.workflow, { shipments_on_hold: 1, for: ADMIN })
  assert.ok(!Number.isNaN(Date.parse(r.body.generated_at)), `generated_at is a time: ${r.body.generated_at}`)
})

await check("Auth's user decides, not the id the token claims", async () => {
  const r = await call(token.claimsAdmin)
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal(r.body.staff.id, ERBIL)
  assert.equal(r.body.quality.for, ERBIL, 'the counts are for the Erbil user')
  assert.equal(count(`start staff id=${ADMIN}`), 0, `nothing is read for the claimed admin: ${trail()}`)
  assert.equal(count(`start ${COUNTS} p_actor=${ADMIN}`), 0, `nothing is read for the claimed admin: ${trail()}`)
})

await check('a token Auth refuses gets 401 and reads no staff data', async () => {
  const r = await call(token.refused)
  assert.equal(r.status, 401, JSON.stringify(r.body))
  assert.deepEqual(r.body, { error: 'Unauthorized' })
  assert.equal(dataReads(), 0, trail())
})

await check('a verified second factor needs the code before any staff data is read', async () => {
  const passwordOnly = await call(token.securedPasswordOnly)
  assert.equal(passwordOnly.status, 401, JSON.stringify(passwordOnly.body))
  assert.deepEqual(passwordOnly.body, { error: 'Unauthorized' })
  assert.equal(dataReads(), 0, trail())
  const withCode = await call(token.securedWithCode)
  assert.equal(withCode.status, 200, JSON.stringify(withCode.body))
  assert.equal(withCode.body.staff.id, SECURED)
})

await check('a signed-in customer or a retired staff member gets 403', async () => {
  for (const who of [token.customer, token.retired]) {
    const r = await call(who)
    assert.equal(r.status, 403, JSON.stringify(r.body))
    assert.deepEqual(r.body, { error: 'Staff permission required' })
  }
  // Also when the counts read drops its connection: the 403 does not wait for it.
  world.failures = { [COUNTS]: true }
  const r = await call(token.retired)
  assert.equal(r.status, 403, JSON.stringify(r.body))
  await settle()
  assert.deepEqual(unhandled, [], 'no promise is left rejected without a handler')
})

await check('a failed staff read gives 503', async () => {
  world.errors = { staff: 'staff table unavailable' }
  const answered = await call(token.admin)
  assert.equal(answered.status, 503, JSON.stringify(answered.body))
  assert.deepEqual(answered.body, { error: 'Data health unavailable' })
  world.errors = {}
  world.failures = { staff: true, [COUNTS]: true }
  const dropped = await call(token.admin)
  assert.equal(dropped.status, 503, JSON.stringify(dropped.body))
  await settle()
  assert.deepEqual(unhandled, [], 'no promise is left rejected without a handler')
})

await check('failed or incomplete counts give 503', async () => {
  world.errors = { [COUNTS]: 'statement timeout' }
  assert.equal((await call(token.admin)).status, 503)
  world.errors = {}
  world.failures = { [COUNTS]: true }
  assert.equal((await call(token.admin)).status, 503)
  world.failures = {}
  world.rpcs.gc_operational_counts = () => ({ data: { quality: { shipments: 1 } }, error: null })
  const partial = await call(token.admin)
  assert.equal(partial.status, 503, JSON.stringify(partial.body))
  assert.deepEqual(partial.body, { error: 'Data health unavailable' })
})

await check('only GET, and only with a bearer token', async () => {
  const posted = await call(token.admin, 'POST')
  assert.equal(posted.status, 405, JSON.stringify(posted.body))
  assert.deepEqual(posted.body, { error: 'Method not allowed' })
  const anonymous = await call(null)
  assert.equal(anonymous.status, 401, JSON.stringify(anonymous.body))
  assert.equal(world.log.length, 0, `nothing is read for either: ${trail()}`)
})

await settle()
if (unhandled.length) { failed.push('unhandled rejections'); console.log(`FAIL a promise was left rejected without a handler: ${unhandled.map(String).join('; ')}`) }
if (failed.length) {
  console.error(`✗ staff-data-health: ${failed.length} of ${passed + failed.length} checks failed: ${failed.join('; ')}`)
  process.exit(1)
}
console.log(`✓ ${passed} staff-data-health checks passed`)
