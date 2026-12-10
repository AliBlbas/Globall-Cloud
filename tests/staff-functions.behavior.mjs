/*
 * Behavioural tests for the staff Edge Functions that are deployed with
 * verify_jwt = true and authorise in code (role, branch, money fields).
 * The Supabase client is replaced by an in-memory stub, so no network or
 * Deno runtime is needed. Run through `npm test`.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'
import { fixtures } from './support/supabase-client-stub.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const STUB_URL = pathToFileURL(path.join(ROOT, 'tests/support/supabase-client-stub.mjs')).href
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'gc-fn-test-'))
console.error = () => {} // functions log masked errors on purpose
const env = { SUPABASE_URL:'http://x', SUPABASE_ANON_KEY:'anon-key', SUPABASE_SERVICE_ROLE_KEY:'service-key' }
let handler
globalThis.Deno = { env:{ get:k=>env[k] }, serve:(fn)=>{ handler = fn } }
async function load(name) {
  const src = fs.readFileSync(path.join(ROOT, `supabase/functions/${name}/index.ts`), 'utf8')
  const diag = ts.transpileModule(src, { reportDiagnostics:true, compilerOptions:{ target:'ES2022', module:'ES2022' } })
  if (diag.diagnostics?.length) throw new Error(name + ' syntax: ' + diag.diagnostics.map(d=>ts.flattenDiagnosticMessageText(d.messageText,'\n')).join('; '))
  const js = diag.outputText.replace(/from 'npm:@supabase\/supabase-js@2'|from "npm:@supabase\/supabase-js@2"/, `from '${STUB_URL}'`)
  const file = path.join(OUT, `${name}.mjs`)
  fs.writeFileSync(file, js)
  await import(`${pathToFileURL(file).href}?${Date.now()}`)
  return handler
}
const staff = (role, branch='all') => ({ id: role, full_name: role, role, branch, is_active: true, email: role+'@x.test' })
fixtures.staff = ['super_admin','admin','accountant','finance','operations','warehouse','delivery','driver'].map(r => staff(r)).concat([{...staff('warehouse'), id:'wh-erbil', branch:'erbil'}])
fixtures.shipments = [{id:1,branch:'erbil',total_amount:100,paid_amount:50,tracking_id:'A',route:'r'},{id:2,branch:'dubai',total_amount:200,paid_amount:0,tracking_id:'B'},{id:3,branch:null,total_amount:5,paid_amount:5,tracking_id:'C'}]
fixtures.finance_transactions = [{id:1}]; fixtures.shipment_invoices=[]; fixtures.company_cost_entries=[]; fixtures.customer_directory=[]
fixtures.customer_chat_threads=[{id:'t1',last_message_at:'x'}]; fixtures.quote_requests=[]; fixtures.customer_chat_messages=[]
fixtures.pricing_rates=[{id:1}]; fixtures.exchange_rates=[]; fixtures.pricing_rules=[]

let pass=0, failc=0
const ok=(name,cond,extra='')=>{ if(cond){pass++} else {failc++; console.log('FAIL',name,extra)} }
async function call(h, token, path, init={}) {
  globalThis.__token = token
  const res = await h(new Request('https://x.test/functions/v1/'+path, { headers:{ Authorization:'Bearer '+token, origin:'https://globall-cloud.pages.dev', ...(init.headers||{}) }, method:init.method||'GET', body:init.body }))
  let body=null; try{ body = await res.json() }catch{}
  return { status:res.status, body }
}

// ---- staff-command-v5
let h = await load('staff-command-v5')
for (const [role, kind, want] of [
  ['warehouse','finance',403],['delivery','finance',403],['operations','finance',403],['finance','finance',200],['accountant','finance',200],['super_admin','finance',200],
  ['warehouse','inbox',403],['driver','inbox',403],['delivery','inbox',403],['operations','inbox',200],['accountant','inbox',200],
  ['driver','pricing',403],['warehouse','pricing',403],['operations','pricing',200],
  ['warehouse','customers',403],['operations','customers',403],['accountant','customers',200],
  ['driver','shipments',200],['driver','alerts',200],['warehouse','profile',200],
]) { const r = await call(h, role, `staff-command-v5?kind=${kind}`); ok(`cmd ${role}/${kind} -> ${want}`, r.status===want, JSON.stringify(r)) }
let r = await call(h,'finance','staff-command-v5?kind=shipments'); ok('finance sees money', r.body.items.length===3 && r.body.items.every(x=>'total_amount' in x))
r = await call(h,'driver','staff-command-v5?kind=shipments'); ok('driver no money', r.body.items.every(x=>!('total_amount' in x)&&!('paid_amount' in x)), JSON.stringify(r.body))
ok('driver (branch all) sees all 3', r.body.items.length===3)
r = await call(h,'wh-erbil','staff-command-v5?kind=shipments'); ok('erbil warehouse branch-scoped (erbil + null)', r.body.items.map(x=>x.id).sort().join()==='1,3', JSON.stringify(r.body))
r = await call(h,'super_admin','staff-command-v5?kind=shipments'); ok('super_admin sees money+all', r.body.items.length===3 && 'total_amount' in r.body.items[0])
r = await call(h,'warehouse','staff-command-v5',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'customer_chat_send',data:{thread_id:'t1',body:'hi'}})}); ok('warehouse chat send blocked', r.status===403, JSON.stringify(r))
r = await call(h,'driver','staff-command-v5',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'finance_payment',data:{}})}); ok('driver payment blocked', r.status===403)
r = await call(h,'warehouse','staff-command-v5',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'pricing_save',data:{}})}); ok('warehouse pricing_save blocked', r.status===403)
r = await call(h,'nobody','staff-command-v5?kind=profile'); ok('unknown user -> 403 (not staff)', r.status===403)
globalThis.__token=''; { const res = await h(new Request('https://x.test/f',{headers:{}})); ok('no auth -> 401', res.status===401) }
fixtures.__dbError='quote_requests'; r = await call(h,'operations','staff-command-v5?kind=inbox'); ok('db error masked as generic 500', r.status===500 && r.body.error==='Internal server error' && !JSON.stringify(r.body).includes('secret_table'), JSON.stringify(r)); delete fixtures.__dbError
r = await call(h,'operations','staff-command-v5?kind=inbox'); ok('inbox ok after', r.status===200)
{ const res = await h(new Request('https://x.test/f',{method:'OPTIONS',headers:{origin:'https://globall-cloud.netlify.app'}})); ok('netlify origin not echoed', res.headers.get('access-control-allow-origin')==='https://globall-cloud.pages.dev') }

// regressions found in review: payment status, profile body, inbox ordering
const jsonPost = (h, role, body) => call(h, role, 'staff-command-v5', { method:'POST', headers:{ 'content-type':'application/json' }, body: JSON.stringify(body) })
fixtures.__rpc = []
r = await jsonPost(h, 'finance', { action:'finance_payment', data:{ invoice_id:'inv1', amount:10 } })
ok('manual payment is accepted', r.status===200, JSON.stringify(r))
ok('manual payment uses an RPC-supported status', fixtures.__rpc.at(-1)?.name==='record_payment_transaction' && fixtures.__rpc.at(-1).args.p_status==='succeeded' && fixtures.__rpc.at(-1).args.p_provider==='manual', JSON.stringify(fixtures.__rpc))
fixtures.staff_profiles = [{ id:1 }]; fixtures.__writes = []
r = await jsonPost(h, 'warehouse', { action:'profile_update', data:{ job_title:'Packer', locale:'ar' } })
{ const w = fixtures.__writes.find(x=>x.table==='staff_profiles'&&x.op==='upsert')?.v
  ok('profile_update (nested data) keeps submitted fields', r.status===200 && w?.job_title==='Packer' && w?.locale==='ar', JSON.stringify([r,fixtures.__writes])) }
fixtures.__writes = []
r = await jsonPost(h, 'warehouse', { action:'profile_update', job_title:'Lead', timezone:'Asia/Dubai' })
{ const w = fixtures.__writes.find(x=>x.table==='staff_profiles'&&x.op==='upsert')?.v
  ok('profile_update (flat body) keeps submitted fields', r.status===200 && w?.job_title==='Lead' && w?.timezone==='Asia/Dubai', JSON.stringify(fixtures.__writes)) }
fixtures.customer_chat_messages = [{ id:'m2', thread_id:'t1', created_at:'2' }, { id:'m1', thread_id:'t1', created_at:'1' }]
r = await call(h,'operations','staff-command-v5?kind=inbox')
ok('inbox lists oldest->newest with the newest as last_message', r.body.threads[0].messages.map(m=>m.id).join()==='m1,m2' && r.body.threads[0].last_message.id==='m2', JSON.stringify(r.body.threads?.[0]))
fixtures.customer_chat_messages = []

// ---- global-cloud-operations
h = await load('global-cloud-operations')
fixtures.customer_directory=[{id:'c1',code:'GC-1',gc_code:'GC-1',name:'Ali',total_spend:999,is_active:true}]
for (const [role, path, want] of [
  ['warehouse','global-cloud-operations/debtors',403],['operations','global-cloud-operations/customer-balance?customer=GC-1',403],['admin','global-cloud-operations/debtors',200],['accountant','global-cloud-operations/customers',403],['driver','global-cloud-operations/health',200],['finance','global-cloud-operations/health',403],
]) { r = await call(h, role, path); ok(`ops ${role} ${path} -> ${want}`, r.status===want, JSON.stringify(r)) }

r = await call(h,'operations','global-cloud-operations/customers'); ok('ops customers: total_spend removed', r.status===200 && r.body.data.every(c=>!('total_spend' in c)), JSON.stringify(r))
r = await call(h,'admin','global-cloud-operations/customers'); ok('admin customers keep total_spend', r.status===200 && 'total_spend' in r.body.data[0], JSON.stringify(r))
r = await call(h,'operations','global-cloud-operations/summary?date=2026-12-10'); ok('ops summary: totals null', r.status===200 && r.body.shipments.billed_total===null && r.body.shipments.paid_total===null && r.body.finance===null, JSON.stringify(r))
r = await call(h,'admin','global-cloud-operations/summary?date=2026-12-10'); ok('admin summary: totals numbers', r.status===200 && typeof r.body.shipments.billed_total==='number' && r.body.finance!==null, JSON.stringify(r))
{ const res = await h(new Request('https://x.test/functions/v1/global-cloud-operations/health',{headers:{origin:'https://globall-cloud.netlify.app',Authorization:'Bearer x'}})); ok('ops: netlify origin rejected', res.status===403) }

// branch scope and creation role on the operations endpoint
fixtures.__ors = []
r = await call(h,'wh-erbil','global-cloud-operations/shipments'); ok('ops warehouse(erbil) shipment search ok', r.status===200)
ok('ops shipment search is branch-scoped for erbil warehouse', fixtures.__ors.some(o=>o.table==='shipments'&&o.expr==='branch.is.null,branch.eq.erbil'), JSON.stringify(fixtures.__ors))
fixtures.__ors = []
r = await call(h,'wh-erbil','global-cloud-operations/shipment?shipment_id=B'); ok('ops warehouse(erbil) shipment lookup ok', r.status===200)
ok('ops single shipment lookup is branch-scoped', fixtures.__ors.some(o=>o.table==='shipments'&&o.expr==='branch.is.null,branch.eq.erbil'), JSON.stringify(fixtures.__ors))
fixtures.__ors = []
r = await call(h,'admin','global-cloud-operations/shipments'); ok('ops admin search ok', r.status===200)
ok('ops admin search is not branch-scoped', !fixtures.__ors.some(o=>o.table==='shipments'&&o.expr.startsWith('branch.')), JSON.stringify(fixtures.__ors))
const create = (role) => call(h, role, 'global-cloud-operations/create-shipment', { method:'POST', headers:{ 'content-type':'application/json' }, body: JSON.stringify({ tracking_id:'TRK-NEW-1', gc_code:'GC-1001' }) })
for (const role of ['driver','delivery']) { r = await create(role); ok(`ops ${role} cannot create shipments`, r.status===403, JSON.stringify(r)) }
for (const role of ['operations','warehouse','admin']) { r = await create(role); ok(`ops ${role} can create shipments`, r.status===201, JSON.stringify(r)) }

// ---- staff-shipment-editor
h = await load('staff-shipment-editor')
const post = (role,data)=>call(h,role,'staff-shipment-editor',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'update',data})})
r = await post('driver',{id:'1'}); ok('editor driver 403', r.status===403)
r = await post('finance',{id:'1'}); ok('editor finance 403', r.status===403)
r = await post('wh-erbil',{id:'2'}); ok('editor branch scope 403 (dubai shipment)', r.status===403, JSON.stringify(r))
r = await post('operations',{id:'1',weight_kg:'abc'}); ok('editor invalid numeric -> 400', r.status===400, JSON.stringify(r))
r = await post('operations',{id:'1',eta:'not-a-date'}); ok('editor invalid ETA -> 400', r.status===400, JSON.stringify(r))
Object.assign(fixtures.shipments[0], { current_location_label:'Erbil hub', service_level:'express', incoterm:'DAP', cargo_description:'boxes', notes:'old note', eta:'2026-12-20T00:00:00.000Z' })
fixtures.__writes = []
r = await post('operations',{id:'1',notes:'new note'})
{ const w = fixtures.__writes.find(x=>x.table==='shipments'&&x.op==='update')?.v
  ok('editor partial update keeps fields that were not sent', r.status===200 && w?.notes==='new note' && w?.current_location_label==='Erbil hub' && w?.service_level==='express' && w?.incoterm==='DAP' && w?.cargo_description==='boxes' && w?.eta==='2026-12-20T00:00:00.000Z', JSON.stringify(w)) }
fixtures.__writes = []
r = await post('operations',{id:'1',notes:'',eta:null})
{ const w = fixtures.__writes.find(x=>x.table==='shipments'&&x.op==='update')?.v
  ok('editor clears a field only when sent explicitly', r.status===200 && w?.notes===null && w?.eta===null && w?.service_level==='express', JSON.stringify(w)) }
fixtures.__dbError='shipments'; r = await post('operations',{id:'1'}); ok('editor db error masked', r.status===500 && r.body.error==='Internal server error', JSON.stringify(r)); delete fixtures.__dbError

// ---- retired stubs
for (const n of ['rapid-responder','staff-v5-data']) { h = await load(n); const res = await h(new Request('https://x.test/f',{headers:{Authorization:'Bearer x'}})); const b = await res.json(); ok(`${n} returns 410`, res.status===410 && b.code==='endpoint_retired') }
fs.rmSync(OUT, { recursive: true, force: true })
console.log(failc ? `${failc} staff-function behaviour check(s) failed (${pass} passed)` : `Staff function behaviour: ${pass} checks passed`)
process.exit(failc ? 1 : 0)
