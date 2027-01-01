// Behaviour of the operations-v4 Edge Function, which the Staff Console calls
// for shipments, customers, alerts, pricing and finance. The function's real
// index.ts runs against an in-memory Supabase (tests/support/timed-supabase-stub.mjs):
// nothing reaches the network, the database or Auth.
// Besides what each call returns, some checks look at the order of the reads:
// a call takes as long as its longest chain of reads that wait for each other.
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
const source = fs.readFileSync(path.join(ROOT, 'supabase/functions/operations-v4/index.ts'), 'utf8')
const compiled = ts.transpileModule(source, { reportDiagnostics: true, compilerOptions: { target: 'ES2022', module: 'ES2022' } })
if (compiled.diagnostics?.length) throw new Error('operations-v4 syntax: ' + compiled.diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('; '))
const linked = linkAssurance(compiled.outputText).replace(/from ['"]npm:@supabase\/supabase-js@2['"]/, `from '${STUB_URL}'`)
assert.ok(linked.includes(STUB_URL), 'operations-v4 imports supabase-js, which the test replaces')
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gc-operations-v4-')), 'operations-v4.mjs')
fs.writeFileSync(file, linked)
await import(pathToFileURL(file).href)
assert.equal(typeof handler, 'function', 'operations-v4 registers a request handler')

// ---- people and tokens
const b64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const jwt = (claims) => `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(claims)}.fixture-signature`
const ADMIN = '11111111-1111-4111-8111-111111111111'
const OPS = '22222222-2222-4222-8222-222222222222'
const ERBIL = '33333333-3333-4333-8333-333333333333'
const RETIRED = '44444444-4444-4444-8444-444444444444'
const person = (id, role, branch, is_active = true) => ({ id, full_name: role, role, branch, is_active, email: `${role}@fixture.invalid` })
world.tables.staff = [person(ADMIN, 'super_admin', 'all'), person(OPS, 'operations', 'all'), person(ERBIL, 'warehouse_erbil', null), person(RETIRED, 'operations', 'all', false)]
const token = {
  admin: jwt({ sub: ADMIN, role: 'authenticated' }),
  ops: jwt({ sub: OPS, role: 'authenticated' }),
  erbil: jwt({ sub: ERBIL, role: 'authenticated' }),
  retired: jwt({ sub: RETIRED, role: 'authenticated' }),
  // Says it is the admin, but Auth answers with the operations user: only Auth's answer counts.
  claimsAdmin: jwt({ sub: ADMIN, role: 'authenticated', session_id: 'auth-says-operations' }),
  // Says it is the admin, but Auth refuses it.
  refused: jwt({ sub: ADMIN, role: 'authenticated', session_id: 'refused' }),
  // Not shaped like a JWT, but Auth knows it.
  opaque: 'opaque-session-fixture',
}
world.users = { [token.admin]: ADMIN, [token.ops]: OPS, [token.erbil]: ERBIL, [token.retired]: RETIRED, [token.claimsAdmin]: OPS, [token.opaque]: ADMIN }

// ---- data
world.tables.customer_directory = [
  { id: 'c1', gc_code: 'GC-1001', name: 'Customer one' },
  { id: 'c2', gc_code: 'GC-1002', name: 'Customer two' },
  { id: 'c3', gc_code: 'GC-1003', name: 'Customer three' },
]
const shipments = [
  { id: 's1', tracking_id: 'T-1', directory_customer_id: 'c1', customer_gc_code: 'GC-1001', branch: 'erbil', status: 'in_transit', total_amount: 100, paid_amount: 40, archived_at: null },
  // No directory id: found by its GC code, written in another case.
  { id: 's2', tracking_id: 'T-2', directory_customer_id: null, customer_gc_code: 'gc-1002', branch: 'dubai', status: 'cancelled', total_amount: 50, paid_amount: 0, archived_at: null },
  { id: 's3', tracking_id: 'T-3', directory_customer_id: 'c1', customer_gc_code: 'GC-1001', branch: 'erbil', operational_status: 'delivered', total_amount: 30, paid_amount: 30, archived_at: null },
  { id: 's4', tracking_id: 'T-4', directory_customer_id: 'c3', customer_gc_code: 'GC-1003', branch: 'dubai', status: 'in_transit', total_amount: 70, paid_amount: 0, archived_at: '2026-02-01T00:00:00Z' },
]
world.tables.shipments = shipments
world.tables.shipment_packages = [
  { shipment_id: 's1', package_code: 'P-1', description: 'Shoes', metadata: { customer_gc_code: 'gc-1001' } },
  { shipment_id: 's1', package_code: 'P-2', metadata: { contents: 'Bags', gc_code: 'GC-1009' } },
]
world.tables.shipment_cargo_items = [
  { shipment_id: 's1', customer_gc_code: 'GC-1001', item_name: 'Phone case', quantity_pc: 10, box_count: 2, weight_kg: 3.5 },
  { shipment_id: 's3', customer_gc_code: 'GC-1001', item_name: '', quantity_pc: null, box_count: 1, notes: 'Loose parts' },
]
world.tables.staff_alerts = [
  { id: 'a1', title: 'Everyone', audience_role: null },
  { id: 'a2', title: 'Admins', audience_role: 'super_admin' },
  { id: 'a3', title: 'Operations', audience_role: 'operations' },
]
world.tables.finance_transactions = [{ id: 'f1', amount: 10 }]
world.tables.v_financial_summary = [{ currency: 'USD', total: 10 }]

// ---- helpers
async function call(who, query = '', body) {
  const response = await handler(new Request(`https://fixture.invalid/functions/v1/operations-v4/${query}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${who}`, origin: 'https://globallcloud.com', ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  }))
  return { status: response.status, body: await response.json() }
}
const trail = () => world.log.join(' | ')
function at(entry) {
  const index = world.log.findIndex((line) => line.startsWith(entry))
  assert.ok(index >= 0, `"${entry}" happened: ${trail()}`)
  return index
}
const count = (prefix) => world.log.filter((line) => line.startsWith(prefix)).length
const staffReads = () => count('start staff id=')
const byId = (items) => Object.fromEntries(items.map((item) => [item.id, item]))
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
  try { await run(); passed++ } catch (error) { failed.push(name); console.log(`FAIL ${name}\n  ${String(error.message).split('\n').join('\n  ')}`) }
}

// ---- who is calling
await check('the staff row is read while Auth checks the token, and only once', async () => {
  world.delays = { auth: 40, staff: 40 }
  const r = await call(token.admin, '?kind=finance')
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.ok(at(`start staff id=${ADMIN}`) < at('end auth'), `the staff read starts before Auth answers: ${trail()}`)
  assert.equal(staffReads(), 1, trail())
})

await check('a token Auth refuses gets 401, even when the early staff read fails too', async () => {
  world.failures = { staff: true }
  const r = await call(token.refused, '?kind=finance')
  assert.equal(r.status, 401, JSON.stringify(r.body))
  assert.equal(r.body.error, 'Unauthorized')
  await settle()
  assert.deepEqual(unhandled, [], 'no promise is left rejected without a handler')
})

await check("Auth's user decides, not the id the token claims", async () => {
  const finance = await call(token.claimsAdmin, '?kind=finance')
  assert.equal(finance.status, 403, `operations may not read finance: ${JSON.stringify(finance.body)}`)
  assert.ok(at(`start staff id=${OPS}`) >= 0)
  const alerts = await call(token.claimsAdmin, '?kind=alerts')
  assert.equal(alerts.status, 200, JSON.stringify(alerts.body))
  assert.deepEqual(alerts.body.items.map((item) => item.id), ['a1', 'a3'], 'the operations alerts, not the admin ones')
})

await check('a token that is not shaped like a JWT still works', async () => {
  const r = await call(token.opaque, '?kind=finance')
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal(staffReads(), 1, trail())
})

await check('a staff read that fails for a valid token is a server error', async () => {
  world.failures = { staff: true }
  const r = await call(token.admin, '?kind=finance')
  assert.equal(r.status, 500, JSON.stringify(r.body))
})

await check('inactive staff and missing tokens are refused', async () => {
  assert.equal((await call(token.retired, '?kind=shipments')).status, 403)
  const response = await handler(new Request('https://fixture.invalid/functions/v1/operations-v4/?kind=shipments', { headers: { origin: 'https://globallcloud.com' } }))
  assert.equal(response.status, 401)
})

await check('a POST uses the same caller', async () => {
  const quote = await call(token.ops, '', { action: 'quote_calculate', data: { actual_weight: 10, length_cm: 50, width_cm: 40, height_cm: 30, rate: 2 } })
  assert.equal(quote.status, 200, JSON.stringify(quote.body))
  assert.equal(quote.body.chargeable_weight, 10)
  assert.equal(quote.body.total, 20)
  assert.equal((await call(token.ops, '', { action: 'pricing_update', data: { id: 'x' } })).status, 403, 'operations may not change prices')
  assert.equal((await call(token.refused, '', { action: 'quote_calculate', data: {} })).status, 401)
})

// ---- alerts
await check('alerts read the staff row once and show the caller role alerts', async () => {
  const r = await call(token.admin, '?kind=alerts')
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.deepEqual(r.body.items.map((item) => item.id), ['a1', 'a2'])
  assert.equal(staffReads(), 1, `one staff read per call: ${trail()}`)
})

// ---- customers
await check('customers: the directory and the first shipments page are read together', async () => {
  world.delays = { customer_directory: 40, shipments: 40 }
  const r = await call(token.admin, '?kind=customers')
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.ok(at('start shipments') < at('end customer_directory'), `the shipments read starts before the directory answers: ${trail()}`)
})

await check('customers: totals, money and branch stay as before', async () => {
  const admin = byId((await call(token.admin, '?kind=customers')).body.items)
  assert.deepEqual(Object.keys(admin).sort(), ['c1', 'c2', 'c3'])
  assert.deepEqual([admin.c1.shipment_count, admin.c1.outstanding_amount], [2, 60], 'c1: two shipments, 60 still owed')
  assert.deepEqual([admin.c2.shipment_count, admin.c2.outstanding_amount], [1, 0], 'c2: found by GC code; a cancelled shipment owes nothing')
  assert.deepEqual([admin.c3.shipment_count, admin.c3.outstanding_amount], [0, 0], 'c3: archived shipments do not count')
  const ops = (await call(token.ops, '?kind=customers')).body.items
  assert.equal(ops.length, 3)
  assert.ok(ops.every((item) => !('outstanding_amount' in item)), 'operations does not see balances')
  assert.equal(byId(ops).c1.shipment_count, 2)
  const erbil = (await call(token.erbil, '?kind=customers')).body.items
  assert.deepEqual(erbil.map((item) => item.id), ['c1'], 'Erbil staff see customers with Erbil shipments only')
  assert.ok(!('outstanding_amount' in erbil[0]))
})

await check('customers: a directory error is reported, then a shipments error', async () => {
  world.errors = { customer_directory: 'directory unavailable' }
  assert.equal((await call(token.admin, '?kind=customers')).status, 500)
  world.errors = { shipments: 'shipments unavailable' }
  assert.equal((await call(token.admin, '?kind=customers')).status, 500)
})


await check('customers: directory goes beyond 2000 rows and does not omit older customers',async()=>{
  const saved=world.tables.customer_directory
  try{
    world.tables.customer_directory=Array.from({length:2053},(_,i)=>({id:'extra-'+i,gc_code:'GC-'+(10000+i),name:'Sample'}))
    const r=await call(token.admin,'?kind=customers')
    assert.equal(r.status,200)
    assert.equal(r.body.items.length,2053)
    assert.equal(count('start customer_directory'),3)
    assert.equal(r.body.items[2052].id,'extra-2052')
  }finally{world.tables.customer_directory=saved}
})

await check('the staff alert page and read action use only the authenticated identity',async()=>{
  const key='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const name='gc_staff_alerts_v1',calls=[]
  world.rpcs[name]=args=>{
    calls.push(args)
    return {error:null,data:args.p_mark?{ok:true,id:args.p_mark}:{filter:'unread',before:null,total:1,unread:1,items:[{id:key,unread:true}],more:false}}
  }
  try{
    const first=await call(token.ops,'?kind=alerts&inbox=unread')
    assert.equal(first.status,200)
    assert.equal(first.body.unread,1)
    assert.equal((await call(token.ops,'?kind=alerts&inbox=invalid')).status,400)
    assert.equal((await call(token.ops,'?kind=alerts&inbox=all&before=wrong')).status,400)
    const read={action:'alert_read',data:{id:key,staff_id:ADMIN,read_by:[ADMIN]}}
    assert.equal((await call(token.retired,'',read)).status,403)
    const response=await call(token.ops,'',read)
    assert.equal(response.status,200)
    assert.equal(response.body.id,key)
    assert.equal(calls.length,2)
    assert.deepEqual(calls[1],{p_staff:OPS,p_mark:key,p_filter:'unread',p_before:null})
    world.errors['rpc:'+name]='gc_forbidden'
    assert.equal((await call(token.ops,'',read)).status,403)
  }finally{delete world.rpcs[name]}
})

await check('combined bell and inbox bind the actor, cursor, source and acknowledgement',async()=>{
  const key='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',name='gc_staff_alerts_v2',calls=[]
  const endpoint='?kind=alerts&v=2&inbox=',now=new Date().toISOString()
  const row={id:key,source:'personal',priority:false,unread:true,title:'Request',created_at:now,
    entity_type:'quote_request',entity_id:key,action_url:'never-follow',read_by:[ADMIN]}
  let patch={}
  world.rpcs[name]=args=>{
    calls.push(args)
    return {error:null,data:{staff_id:OPS,...(args.p_mark?{ok:true,id:key,source:'personal'}:{
      version:2,filter:args.p_filter,before:args.p_before,before_source:args.p_source,total:1,unread:1,priority:0,
      personal:1,personal_unread:1,latest:now,items:args.p_filter==='summary'?[]:[row],more:false
    }),...patch}}
  }
  try{
    const res=await call(token.claimsAdmin,endpoint+'unread&staff_id='+ADMIN)
    assert.equal(res.status,200)
    assert.equal(res.body.items[0].entity_id,key)
    assert.doesNotMatch(JSON.stringify(res.body),/never-follow|read_by|action_url/)
    assert.equal(calls[0].p_staff,OPS)
    const summary=await call(token.ops,endpoint+'summary')
    assert.equal(summary.status,200)
    assert.deepEqual(summary.body.items,[])
    await call(token.ops,endpoint+'all&before='+key+'&source=staff')
    assert.deepEqual(calls.at(-1),{p_staff:OPS,p_mark:null,p_before:key,p_source:'staff',p_filter:'all'})
    const read={action:'staff_inbox_read',data:{id:key,source:'personal',staff_id:ADMIN,read_by:[ADMIN]}}
    for(const bad of ['summary&before='+key+'&source=staff','unread&source=staff','all&before='+key,
      'bogus','all&source=other&before='+key,'all&source=personal&before=bad']){
      assert.equal((await call(token.ops,endpoint+bad)).status,400,bad)
    }
    assert.equal((await call(token.retired,'',read)).status,403)
    assert.equal((await call(token.refused,endpoint+'summary')).status,401)
    assert.equal((await call(token.ops,'',{...read,data:{id:key}})).status,400)
    assert.equal(calls.length,3)
    assert.equal((await call(token.claimsAdmin,'',read)).status,200)
    assert.deepEqual(calls.at(-1),{p_staff:OPS,p_filter:'unread',p_before:null,p_source:'personal',p_mark:key})
    patch={source:'staff'}
    assert.equal((await call(token.ops,'',read)).status,500)
    for(patch of [{staff_id:ADMIN},{unread:-1},{personal_unread:2},{more:true},{items:[{...row,source:'external'}]}]){
      assert.equal((await call(token.ops,endpoint+'unread')).status,500)
    }
    patch={items:[row]}
    assert.equal((await call(token.ops,endpoint+'summary')).status,500)
    for(const [reason,status] of [['gc_alert_changed',400],['gc_forbidden',403],['gc_invalid',400],['internal',500]]){
      world.errors['rpc:'+name]=reason
      assert.equal((await call(token.ops,'',read)).status,status)
    }
  }finally{delete world.rpcs[name]}
})

await check('customers: every page of shipments is counted', async () => {
  const extra = Array.from({ length: 1000 }, (_, i) => ({ id: `bulk-${i}`, directory_customer_id: 'c2', customer_gc_code: 'GC-1002', branch: 'dubai', status: 'in_transit', total_amount: 3, paid_amount: 1, archived_at: null }))
  world.tables.shipments = [...shipments, ...extra]
  try {
    const items = byId((await call(token.admin, '?kind=customers')).body.items)
    assert.equal(count('start shipments'), 2, `the second page is read too: ${trail()}`)
    assert.deepEqual([items.c2.shipment_count, items.c2.outstanding_amount], [1001, 2000])
    assert.deepEqual([items.c1.shipment_count, items.c1.outstanding_amount], [2, 60])
  } finally {
    world.tables.shipments = shipments
  }
})

// ---- shipments
await check('shipments: packages and cargo items are read together', async () => {
  world.delays = { shipment_packages: 40, shipment_cargo_items: 40 }
  const r = await call(token.admin, '?kind=shipments')
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.ok(at('start shipment_cargo_items') < at('end shipment_packages'), `the cargo read starts before the packages answer: ${trail()}`)
})

await check('shipments: contents, counts, money and branch stay as before', async () => {
  const admin = (await call(token.admin, '?kind=shipments')).body
  assert.deepEqual([admin.total, admin.page, admin.page_size, admin.has_more], [4, 1, 500, false])
  const s = byId(admin.items)
  assert.deepEqual(
    [s.s1.package_count, s.s1.cargo_item_count, s.s1.cargo_piece_count, s.s1.cargo_carton_count, s.s1.customer_goods_count],
    [2, 1, 10, 2, 2],
  )
  assert.deepEqual(s.s1.cargo_contents, ['Shoes', 'Bags', 'Phone case (10 pc, 2 box, 3.5 kg)'])
  assert.deepEqual([s.s3.package_count, s.s3.cargo_item_count, s.s3.cargo_carton_count, s.s3.cargo_contents], [0, 1, 1, ['Loose parts']])
  assert.deepEqual([s.s2.package_count, s.s2.cargo_item_count, s.s2.customer_goods_count], [0, 0, 1])
  assert.equal(s.s1.total_amount, 100)
  const ops = (await call(token.ops, '?kind=shipments')).body.items
  assert.ok(ops.every((item) => !('total_amount' in item) && !('paid_amount' in item)), 'operations does not see prices')
  const erbil = (await call(token.erbil, '?kind=shipments')).body
  assert.deepEqual(erbil.items.map((item) => item.id).sort(), ['s1', 's3'])
  assert.equal(erbil.total, 2)
})

await check('shipments: a failed packages or cargo read leaves only that part empty', async () => {
  world.failures = { shipment_packages: true }
  world.errors = { shipment_cargo_items: 'cargo unavailable' }
  const r = await call(token.admin, '?kind=shipments')
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal(r.body.items.length, 4)
  assert.ok(r.body.items.every((item) => item.package_count === 0 && item.cargo_item_count === 0))
  await settle()
  assert.deepEqual(unhandled, [])
})

console.log(failed.length ? `\n${failed.length} of ${failed.length + passed} operations-v4 checks failed.` : `✓ ${passed} operations-v4 checks passed: one staff read per call, read alongside Auth; independent reads run together; results unchanged.`)
if (failed.length) process.exit(1)
