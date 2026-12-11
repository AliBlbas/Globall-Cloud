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
fixtures.staff = ['super_admin','admin','accountant','finance','operations','warehouse','warehouse_uae','warehouse_erbil','delivery','driver'].map(r => staff(r)).concat([{...staff('warehouse'), id:'wh-erbil', branch:'erbil'}, {...staff('warehouse_erbil'), id:'wh-erbil-unset', branch:null}, {...staff('operations'), id:'ops-dubai', branch:'dubai'}])
fixtures.shipments = [{id:1,branch:'erbil',total_amount:100,paid_amount:50,tracking_id:'A',route:'r'},{id:2,branch:'dubai',total_amount:200,paid_amount:0,tracking_id:'B',assigned_staff_id:'delivery'},{id:3,branch:null,total_amount:5,paid_amount:5,tracking_id:'C'}]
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
r = await call(h,'wh-erbil','staff-command-v5?kind=shipments'); ok('branch-limited staff see only their branch (no branchless rows)', r.body.items.map(x=>x.id).join()==='1', JSON.stringify(r.body))
r = await call(h,'warehouse_uae','staff-command-v5?kind=shipments'); ok('warehouse_uae with branch "all" is still limited to dubai', r.body.items.map(x=>x.id).join()==='2', JSON.stringify(r.body))
r = await call(h,'wh-erbil-unset','staff-command-v5?kind=shipments'); ok('warehouse_erbil with no branch is still limited to erbil', r.body.items.map(x=>x.id).join()==='1', JSON.stringify(r.body))
r = await call(h,'ops-dubai','staff-command-v5?kind=shipments'); ok('operations with a branch is limited to it', r.body.items.map(x=>x.id).join()==='2', JSON.stringify(r.body))
r = await call(h,'accountant','staff-command-v5?kind=shipments'); ok('accountant is not branch-limited', r.body.items.length===3)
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
const I1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', I2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', IV = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
fixtures.shipment_invoices = [{ id:I1, status:'issued' }, { id:I2, status:'issued' }, { id:IV, status:'void' }]
fixtures.__rpc = []
r = await jsonPost(h, 'accountant', { action:'finance_payment', data:{ invoice_id:I1, amount:10, idempotency_key:'form-abc-123' } })
ok('manual payment is accepted', r.status===200, JSON.stringify(r))
ok('manual payment uses an RPC-supported status', fixtures.__rpc.at(-1)?.name==='record_payment_transaction' && fixtures.__rpc.at(-1).args.p_status==='succeeded' && fixtures.__rpc.at(-1).args.p_provider==='manual', JSON.stringify(fixtures.__rpc))

// payment retries and roles (record_payment_transaction only accepts admin/super_admin/accountant)
const pay = (role, data) => jsonPost(h, role, { action:'finance_payment', data })
fixtures.__rpc = []
r = await pay('accountant', { invoice_id:I1, amount:10 }); ok('payment without idempotency_key is rejected (400)', r.status===400 && fixtures.__rpc.length===0, JSON.stringify(r))
r = await pay('accountant', { invoice_id:I1, amount:10, idempotency_key:'short' }); ok('payment with a too-short idempotency_key is rejected', r.status===400 && fixtures.__rpc.length===0, JSON.stringify(r))
r = await pay('finance', { invoice_id:I1, amount:10, idempotency_key:'form-abc-123' }); ok('finance role gets a clear 403 (the RPC would reject it)', r.status===403 && fixtures.__rpc.length===0, JSON.stringify(r))
for (const role of ['admin','super_admin']) { r = await pay(role, { invoice_id:I1, amount:10, idempotency_key:'form-abc-123' }); ok(`${role} can record a payment`, r.status===200, JSON.stringify(r)) }
fixtures.__rpc = []
await pay('accountant', { invoice_id:I1, amount:10, idempotency_key:'form-abc-123' }); await pay('accountant', { invoice_id:I1, amount:10, idempotency_key:'form-abc-123' })
ok('a retry sends the same idempotency key to the RPC', fixtures.__rpc.length===2 && fixtures.__rpc[0].args.p_idempotency_key===fixtures.__rpc[1].args.p_idempotency_key, JSON.stringify(fixtures.__rpc))
await pay('accountant', { invoice_id:I2, amount:10, idempotency_key:'form-abc-123' })
ok('the same client key on another invoice is a different payment', fixtures.__rpc[2].args.p_idempotency_key!==fixtures.__rpc[0].args.p_idempotency_key, JSON.stringify(fixtures.__rpc))

// void invoices, unknown invoices and RPC business errors
fixtures.__rpc = []
r = await pay('accountant', { invoice_id:IV, amount:10, idempotency_key:'form-abc-123' }); ok('payment on a void invoice is rejected (400) before the RPC', r.status===400 && fixtures.__rpc.length===0, JSON.stringify(r))
r = await pay('accountant', { invoice_id:'dddddddd-dddd-4ddd-8ddd-dddddddddddd', amount:10, idempotency_key:'form-abc-123' }); ok('payment on an unknown invoice is rejected (400)', r.status===400 && fixtures.__rpc.length===0, JSON.stringify(r))
r = await pay('accountant', { invoice_id:'inv-not-a-uuid', amount:10, idempotency_key:'form-abc-123' }); ok('payment with a malformed invoice id is rejected (400)', r.status===400 && fixtures.__rpc.length===0, JSON.stringify(r))
fixtures.__rpcError = 'Settlement exceeds invoice total'
r = await pay('accountant', { invoice_id:I1, amount:999999, idempotency_key:'form-over-1' }); ok('overpayment refused by the RPC becomes a clear 400', r.status===400 && /at most the invoice balance/.test(r.body?.error||''), JSON.stringify(r))
fixtures.__rpcError = 'duplicate key value violates constraint "secret_idx"'
r = await pay('accountant', { invoice_id:I1, amount:10, idempotency_key:'form-err-1' }); ok('other RPC errors stay masked as 500', r.status===500 && r.body.error==='Internal server error' && !JSON.stringify(r.body).includes('secret_idx'), JSON.stringify(r))
delete fixtures.__rpcError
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

// customer balances cover every shipment, not the first 5000
{ const saved = fixtures.shipments, savedDir = fixtures.customer_directory
  fixtures.customer_directory = [{ id:'c1', gc_code:'GC-1', name:'Ali', created_at:'1' }]
  fixtures.shipments = Array.from({ length:6200 }, (_, i) => ({ id:'s'+i, directory_customer_id:'c1', total_amount:1, paid_amount:0, created_at:'2026-01-01' })).concat([{ id:'other', directory_customer_id:'c9', total_amount:50, paid_amount:0 }, { id:'none', directory_customer_id:null, total_amount:70, paid_amount:0 }])
  r = await call(h,'accountant','staff-command-v5?kind=customers')
  ok('customer outstanding_amount counts all 6200 shipments', r.status===200 && r.body.items[0].outstanding_amount===6200 && r.body.items[0].shipment_count===6200, JSON.stringify(r.body?.items?.[0]))
  fixtures.shipments = saved; fixtures.customer_directory = savedDir }

// customer balances are kept per currency
{ const savedS = fixtures.shipments, savedD = fixtures.customer_directory
  fixtures.customer_directory = [{ id:'c1', gc_code:'GC-1001', name:'Ali', created_at:'2' }, { id:'c2', gc_code:'GC-2002', name:'Zed', created_at:'1' }]
  fixtures.shipments = [{ id:'a', directory_customer_id:'c1', total_amount:100, paid_amount:40, currency:'USD' }, { id:'b', directory_customer_id:'c1', total_amount:1500000, paid_amount:0, currency:'IQD' }, { id:'c', directory_customer_id:'c2', total_amount:80, paid_amount:30, currency:'USD' }]
  r = await call(h,'accountant','staff-command-v5?kind=customers')
  const ali = r.body.items.find(x=>x.id==='c1'), zed = r.body.items.find(x=>x.id==='c2')
  ok('mixed-currency customer has no single outstanding_amount', ali.outstanding_amount===null && ali.mixed_currencies===true && ali.outstanding_by_currency.USD===60 && ali.outstanding_by_currency.IQD===1500000, JSON.stringify(ali))
  ok('single-currency customer keeps outstanding_amount', zed.outstanding_amount===50 && zed.mixed_currencies===false && zed.outstanding_by_currency.USD===50, JSON.stringify(zed))
  fixtures.shipments = savedS; fixtures.customer_directory = savedD }

// the stored counters default to 0 and nothing maintains them, so the figures computed from the shipments win
{ const savedS = fixtures.shipments, savedD = fixtures.customer_directory
  fixtures.customer_directory = [{ id:'c1', gc_code:'GC-1001', name:'Ali', created_at:'3', total_shipments:0, total_spend:0 }, { id:'c2', gc_code:'GC-2002', name:'Zed', created_at:'2', total_shipments:7, total_spend:123 }, { id:'c3', gc_code:'GC-3003', name:'Mix', created_at:'1', total_shipments:0, total_spend:0 }]
  fixtures.shipments = [{ id:'a', directory_customer_id:'c1', total_amount:100, paid_amount:40, currency:'USD' }, { id:'b', directory_customer_id:'c1', total_amount:50, paid_amount:0, currency:'USD' }, { id:'m1', directory_customer_id:'c3', total_amount:10, paid_amount:0, currency:'USD' }, { id:'m2', directory_customer_id:'c3', total_amount:900, paid_amount:0, currency:'IQD' }]
  r = await call(h,'accountant','staff-command-v5?kind=customers')
  const byId = Object.fromEntries(r.body.items.map(x=>[x.id,x]))
  ok('customer counters come from the shipments, not the default-0 stored columns', byId.c1.shipment_count===2 && byId.c1.total_spend===150, JSON.stringify(byId.c1))
  ok('a customer with no linked shipment keeps its stored counters', byId.c2.shipment_count===7 && byId.c2.total_spend===123, JSON.stringify(byId.c2))
  ok('total_spend is not summed across currencies', byId.c3.shipment_count===2 && byId.c3.total_spend===null, JSON.stringify(byId.c3))
  fixtures.shipments = savedS; fixtures.customer_directory = savedD }

// void invoices do not count as revenue or debt
{ const savedI = fixtures.shipment_invoices, savedD = fixtures.customer_directory, savedS = fixtures.shipments
  fixtures.customer_directory = []; fixtures.shipments = []
  fixtures.shipment_invoices = [{ id:'v1', invoice_number:'INV-A', shipment_id:'x', customer_user_id:null, total:100, paid_total:0, currency:'USD', status:'issued', created_at:'2' }, { id:'v2', invoice_number:'INV-B', shipment_id:'y', customer_user_id:null, total:500, paid_total:0, currency:'USD', status:'void', created_at:'1' }]
  r = await call(h,'accountant','staff-command-v5?kind=finance')
  ok('void invoices are not revenue or outstanding', r.body.summary.revenue.USD===100 && r.body.summary.outstanding.USD===100 && r.body.summary.collected.USD===0, JSON.stringify(r.body.summary))
  ok('void invoices are not listed as debts but stay in the invoice list', r.body.customer_debts.length===1 && r.body.customer_debts[0].invoice_id==='v1' && r.body.invoices.length===2, JSON.stringify(r.body))
  fixtures.shipment_invoices = savedI; fixtures.customer_directory = savedD; fixtures.shipments = savedS }

// debtors resolve through the shipment when the invoice has no Auth user
{ const saved = { s:fixtures.shipments, d:fixtures.customer_directory, i:fixtures.shipment_invoices }
  const SH1 = '11111111-1111-4111-8111-111111111111', SH2 = '22222222-2222-4222-8222-222222222222'
  fixtures.customer_directory = [{ id:'c1', gc_code:'GC-1', code:'GC-1', name:'Ali', auth_user_id:null }]
  fixtures.shipments = [{ id:SH1, directory_customer_id:'c1', customer_gc_code:'GC-1', customer_name:'Ali' }, { id:SH2, directory_customer_id:null, customer_gc_code:'GC-77', customer_name:'Walk-in' }]
  fixtures.shipment_invoices = [{ id:'i1', invoice_number:'INV-1', shipment_id:SH1, customer_user_id:null, total:100, paid_total:10, currency:'USD', created_at:'2' }, { id:'i2', invoice_number:'INV-2', shipment_id:SH2, customer_user_id:null, total:40, paid_total:0, currency:'USD', created_at:'1' }, { id:'i3', invoice_number:'INV-3', shipment_id:SH1, customer_user_id:null, total:5, paid_total:5, currency:'USD', created_at:'0' }]
  r = await call(h,'accountant','staff-command-v5?kind=finance')
  const debts = r.body?.customer_debts ?? []
  ok('debt via shipment.directory_customer_id shows the GC code and name', debts.find(d=>d.invoice_id==='i1')?.gc_code==='GC-1' && debts.find(d=>d.invoice_id==='i1')?.customer_name==='Ali', JSON.stringify(debts))
  ok('debt falls back to the shipment customer fields', debts.find(d=>d.invoice_id==='i2')?.gc_code==='GC-77' && debts.find(d=>d.invoice_id==='i2')?.customer_name==='Walk-in', JSON.stringify(debts))
  ok('paid invoices are not listed as debts', debts.length===2, JSON.stringify(debts))
  fixtures.shipments = saved.s; fixtures.customer_directory = saved.d; fixtures.shipment_invoices = saved.i }

// chat threads need an owner
{ const savedDir = fixtures.customer_directory, savedMsg = fixtures.customer_chat_messages
  fixtures.customer_chat_messages = [{ id:'m9', thread_id:'t1', created_at:'3' }]
  const send = (role, data) => jsonPost(h, role, { action:'customer_chat_send', data })
  fixtures.__writes = []
  r = await send('operations', { body:'hello' }); ok('new chat thread without a customer is rejected (400)', r.status===400 && !fixtures.__writes.some(w=>w.table==='customer_chat_threads'), JSON.stringify(r))
  r = await send('operations', { body:'hello', customer_user_id:'not-a-uuid' }); ok('new chat thread with a malformed customer id is rejected', r.status===400, JSON.stringify(r))
  fixtures.customer_directory = []
  r = await send('operations', { body:'hello', gc_code:'GC-1001' }); ok('unknown GC code cannot open a thread', r.status===400 && !fixtures.__writes.some(w=>w.table==='customer_chat_threads'), JSON.stringify(r))
  fixtures.customer_directory = [{ id:'c1', gc_code:'GC-1001', code:'GC-1001', auth_user_id:'33333333-3333-4333-8333-333333333333' }]
  r = await send('operations', { body:'hello', gc_code:'GC-1001' }); const t1 = fixtures.__writes.find(w=>w.table==='customer_chat_threads'&&w.op==='insert')?.v
  ok('GC code resolves the customer account that owns the thread', r.status===200 && t1?.customer_user_id==='33333333-3333-4333-8333-333333333333', JSON.stringify([r,t1]))
  fixtures.__writes = []
  r = await send('operations', { body:'hello', customer_user_id:'44444444-4444-4444-8444-444444444444' }); const t2 = fixtures.__writes.find(w=>w.table==='customer_chat_threads'&&w.op==='insert')?.v
  ok('explicit customer_user_id owns the thread', r.status===200 && t2?.customer_user_id==='44444444-4444-4444-8444-444444444444', JSON.stringify([r,t2]))
  { const savedT = fixtures.customer_chat_threads
    fixtures.customer_chat_threads = [{ id:'t1', last_message_at:'x' }, { id:'tc', status:'closed' }]
    fixtures.__writes = []
    r = await send('operations', { body:'hello', thread_id:'tc' }); ok('staff cannot post into a closed thread', r.status===400 && !fixtures.__writes.some(w=>w.table==='customer_chat_messages'), JSON.stringify([r, fixtures.__writes]))
    r = await send('operations', { body:'hello', thread_id:'t1' }); ok('an open thread still takes staff messages', r.status===200 && fixtures.__writes.some(w=>w.table==='customer_chat_messages'&&w.op==='insert'), JSON.stringify(r))
    fixtures.customer_chat_threads = savedT }
  fixtures.customer_directory = savedDir; fixtures.customer_chat_messages = savedMsg }

// ---- global-cloud-operations
h = await load('global-cloud-operations')
fixtures.customer_directory=[{id:'c1',code:'GC-1001',gc_code:'GC-1001',name:'Ali',total_spend:999,is_active:true}]
for (const [role, path, want] of [
  ['warehouse','global-cloud-operations/debtors',403],['operations','global-cloud-operations/customer-balance?customer=GC-1',403],['admin','global-cloud-operations/debtors',200],['accountant','global-cloud-operations/customers',403],['driver','global-cloud-operations/health',200],['finance','global-cloud-operations/health',403],
]) { r = await call(h, role, path); ok(`ops ${role} ${path} -> ${want}`, r.status===want, JSON.stringify(r)) }

r = await call(h,'operations','global-cloud-operations/customers'); ok('ops customers: total_spend removed', r.status===200 && r.body.data.every(c=>!('total_spend' in c)), JSON.stringify(r))
r = await call(h,'admin','global-cloud-operations/customers'); ok('admin customers keep total_spend', r.status===200 && 'total_spend' in r.body.data[0], JSON.stringify(r))
r = await call(h,'operations','global-cloud-operations/summary?date=2026-12-10'); ok('ops summary: totals null', r.status===200 && r.body.shipments.billed_total===null && r.body.shipments.paid_total===null && r.body.finance===null, JSON.stringify(r))
r = await call(h,'admin','global-cloud-operations/summary?date=2026-12-10'); ok('admin summary: totals numbers', r.status===200 && typeof r.body.shipments.billed_total==='number' && r.body.finance!==null, JSON.stringify(r))
{ const res = await h(new Request('https://x.test/functions/v1/global-cloud-operations/health',{headers:{origin:'https://globall-cloud.netlify.app',Authorization:'Bearer x'}})); ok('ops: netlify origin rejected', res.status===403) }

// branch scope and creation role on the operations endpoint
const branchEq = (table) => fixtures.__eqs.filter(e=>e.table===table&&e.col==='branch').map(e=>e.val).join()
fixtures.__eqs = []
r = await call(h,'wh-erbil','global-cloud-operations/shipments'); ok('ops warehouse(erbil) shipment search ok', r.status===200)
ok('ops shipment search is branch-scoped for erbil warehouse', branchEq('shipments')==='erbil', JSON.stringify(fixtures.__eqs))
fixtures.__eqs = []
r = await call(h,'wh-erbil','global-cloud-operations/shipment?shipment_id=B'); ok('ops warehouse(erbil) shipment lookup ok', r.status===200)
ok('ops single shipment lookup is branch-scoped', branchEq('shipments')==='erbil', JSON.stringify(fixtures.__eqs))
fixtures.__eqs = []
r = await call(h,'warehouse_uae','global-cloud-operations/shipments'); ok('ops warehouse_uae (branch "all") search ok', r.status===200)
ok('ops warehouse_uae is limited to dubai even though its staff row says "all"', branchEq('shipments')==='dubai', JSON.stringify(fixtures.__eqs))
fixtures.__eqs = []
r = await call(h,'admin','global-cloud-operations/shipments'); ok('ops admin search ok', r.status===200)
ok('ops admin search is not branch-scoped', branchEq('shipments')==='', JSON.stringify(fixtures.__eqs))

// customer lookups follow the same branch limit
{ const saved = { d:fixtures.customer_directory, s:fixtures.shipments }
  fixtures.customer_directory = [{ id:'c1', code:'GC-1001', gc_code:'GC-1001', name:'Ali', phone:'070', city:'Erbil', total_spend:9, is_active:true }, { id:'c2', code:'GC-2002', gc_code:'GC-2002', name:'Zed', phone:'071', city:'Dubai', total_spend:5, is_active:true }]
  fixtures.shipments = [{ id:'a', branch:'erbil', directory_customer_id:'c1' }, { id:'b', branch:'dubai', directory_customer_id:'c2' }, { id:'c', branch:null, directory_customer_id:'c2' }]
  r = await call(h,'wh-erbil','global-cloud-operations/customers'); ok('ops customer list for a branch user only has customers with shipments in that branch', r.status===200 && r.body.data.map(c=>c.id).join()==='c1', JSON.stringify(r.body))
  r = await call(h,'warehouse_uae','global-cloud-operations/customers'); ok('ops customer list for warehouse_uae is limited to dubai customers', r.status===200 && r.body.data.map(c=>c.id).join()==='c2', JSON.stringify(r.body))
  r = await call(h,'admin','global-cloud-operations/customers'); ok('ops customer list for admin has everyone', r.status===200 && r.body.data.length===2, JSON.stringify(r.body))
  r = await call(h,'operations','global-cloud-operations/customers'); ok('ops customer list for unlimited operations has everyone', r.status===200 && r.body.data.length===2, JSON.stringify(r.body))
  r = await call(h,'wh-erbil','global-cloud-operations/customers?customer=GC-2002'); ok('ops customer lookup of another branch customer looks like "not found"', r.status===404, JSON.stringify(r))
  r = await call(h,'wh-erbil','global-cloud-operations/customers?customer=GC-1001'); ok('ops customer lookup inside the branch works', r.status===200 && r.body.data[0].id==='c1', JSON.stringify(r))
  fixtures.customer_directory = saved.d; fixtures.shipments = saved.s }

{ const saved = { d:fixtures.customer_directory, s:fixtures.shipments }
  fixtures.customer_directory = [{ id:'c1', code:'GC-1001', gc_code:'GC-1001', name:'Ali', is_active:true }, { id:'c2', code:'GC-2002', gc_code:'GC-2002', name:'Zed', is_active:true }]
  fixtures.shipments = [{ id:'a', branch:'erbil', directory_customer_id:null, customer_gc_code:'GC-1001' }, { id:'b', branch:'dubai', directory_customer_id:null, customer_gc_code:'GC-2002' }]
  r = await call(h,'wh-erbil','global-cloud-operations/customers'); ok('branch customer list also matches shipments that only carry the GC code', r.status===200 && r.body.data.map(c=>c.id).join()==='c1', JSON.stringify(r.body))
  r = await call(h,'wh-erbil','global-cloud-operations/customers?customer=GC-1001'); ok('branch customer lookup works through the GC code', r.status===200 && r.body.data[0].id==='c1', JSON.stringify(r))
  r = await call(h,'wh-erbil','global-cloud-operations/customers?customer=GC-2002'); ok('GC-code matching does not leak other branches', r.status===404, JSON.stringify(r))
  fixtures.customer_directory = saved.d; fixtures.shipments = saved.s }

// driver and delivery accounts only see the shipments assigned to them
fixtures.__eqs = []
r = await call(h,'driver','global-cloud-operations/shipments'); ok('ops driver search ok', r.status===200)
ok('ops driver search is limited to assigned shipments', fixtures.__eqs.some(e=>e.table==='shipments'&&e.col==='assigned_staff_id'&&e.val==='driver'), JSON.stringify(fixtures.__eqs))
fixtures.__eqs = []
r = await call(h,'delivery','global-cloud-operations/shipment?shipment_id=B'); ok('ops delivery detail lookup ok', r.status===200)
ok('ops delivery lookup is limited to assigned shipments', fixtures.__eqs.some(e=>e.table==='shipments'&&e.col==='assigned_staff_id'&&e.val==='delivery'), JSON.stringify(fixtures.__eqs))
fixtures.__eqs = []
r = await call(h,'operations','global-cloud-operations/shipments'); ok('ops operations search ok', r.status===200)
ok('ops operations is not limited to assigned shipments', !fixtures.__eqs.some(e=>e.col==='assigned_staff_id'), JSON.stringify(fixtures.__eqs))
{ const saved = { d:fixtures.customer_directory, s:fixtures.shipments }
  fixtures.customer_directory = [{ id:'c1', code:'GC-1001', gc_code:'GC-1001', name:'Ali', is_active:true }, { id:'c2', code:'GC-2002', gc_code:'GC-2002', name:'Zed', is_active:true }]
  fixtures.shipments = [{ id:'a', branch:'erbil', directory_customer_id:'c1', assigned_staff_id:'driver' }, { id:'b', branch:'erbil', directory_customer_id:'c2', assigned_staff_id:'someone-else' }]
  r = await call(h,'driver','global-cloud-operations/customers'); ok('ops driver only sees customers of assigned shipments', r.status===200 && r.body.data.map(c=>c.id).join()==='c1', JSON.stringify(r.body))
  r = await call(h,'driver','global-cloud-operations/customers?customer=GC-2002'); ok('ops driver cannot look up other customers', r.status===404, JSON.stringify(r))
  fixtures.customer_directory = saved.d; fixtures.shipments = saved.s }

// the daily/monthly summary follows the same scope
fixtures.__eqs = []
r = await call(h,'wh-erbil','global-cloud-operations/summary?date=2026-12-10'); ok('ops summary ok for a branch user', r.status===200)
ok('ops summary is branch-scoped', branchEq('shipments')==='erbil', JSON.stringify(fixtures.__eqs))
fixtures.__eqs = []
r = await call(h,'driver','global-cloud-operations/summary?date=2026-12-10'); ok('ops summary for a driver is limited to assigned shipments', r.status===200 && fixtures.__eqs.some(e=>e.table==='shipments'&&e.col==='assigned_staff_id'&&e.val==='driver'), JSON.stringify(fixtures.__eqs))
fixtures.__eqs = []
r = await call(h,'admin','global-cloud-operations/summary?date=2026-12-10'); ok('ops summary for admin is unscoped', r.status===200 && !fixtures.__eqs.some(e=>e.table==='shipments'), JSON.stringify(fixtures.__eqs))

// currencies are never added together
{ const saved = fixtures.shipments, savedD = fixtures.customer_directory
  fixtures.customer_directory = [{ id:'c1', code:'GC-1001', gc_code:'GC-1001', name:'Ali', is_active:true }]
  fixtures.shipments = [{ id:'a', customer_gc_code:'GC-1001', customer_name:'Ali', total_amount:100, paid_amount:40, currency:'USD', status:'pending', type:'air' }, { id:'b', customer_gc_code:'GC-1001', customer_name:'Ali', total_amount:1500000, paid_amount:0, currency:'IQD', status:'pending', type:'air' }]
  r = await call(h,'admin','global-cloud-operations/summary?date=2026-12-10'); ok('ops summary keeps currencies apart', r.status===200 && r.body.shipments.mixed_currencies===true && r.body.shipments.billed_total===null && r.body.shipments.by_currency.USD.outstanding===60 && r.body.shipments.by_currency.IQD.billed===1500000, JSON.stringify(r.body.shipments))
  r = await call(h,'admin','global-cloud-operations/customer-balance?customer=GC-1001'); ok('ops customer balance keeps currencies apart', r.status===200 && r.body.balance.mixed_currencies===true && r.body.balance.outstanding_on_shipments===null && r.body.balance.by_currency.USD.outstanding===60 && r.body.balance.by_currency.IQD.billed===1500000, JSON.stringify(r.body.balance))
  r = await call(h,'admin','global-cloud-operations/debtors'); ok('ops debtors are listed per currency', r.status===200 && r.body.data.length===2 && r.body.data.map(d=>d.currency).sort().join()==='IQD,USD', JSON.stringify(r.body))
  fixtures.shipments = [{ id:'a', customer_gc_code:'GC-1001', total_amount:100, paid_amount:40, currency:'USD', status:'pending', type:'air' }]
  r = await call(h,'admin','global-cloud-operations/summary?date=2026-12-10'); ok('single-currency summary keeps plain totals', r.body.shipments.mixed_currencies===false && r.body.shipments.billed_total===100 && r.body.shipments.outstanding_total===60, JSON.stringify(r.body.shipments))
  r = await call(h,'admin','global-cloud-operations/customer-balance?customer=GC-1001'); ok('single-currency balance keeps plain totals', r.body.balance.currency==='USD' && r.body.balance.outstanding_on_shipments===60 && r.body.balance.mixed_currencies===false, JSON.stringify(r.body.balance))
  fixtures.shipments = saved; fixtures.customer_directory = savedD }

// archived shipments are not debt, and every paged query orders by a unique column
{ const saved = fixtures.shipments, savedD = fixtures.customer_directory
  const orderedById = () => fixtures.__orders.some(o=>o.table==='shipments'&&o.col==='id')
  fixtures.customer_directory = [{ id:'c1', code:'GC-1001', gc_code:'GC-1001', name:'Ali', is_active:true }]
  fixtures.shipments = [{ id:'a', customer_gc_code:'GC-1001', customer_name:'Ali', total_amount:100, paid_amount:40, currency:'USD', created_at:'2026-01-01' }, { id:'z', customer_gc_code:'GC-1001', customer_name:'Ali', total_amount:900, paid_amount:0, currency:'USD', created_at:'2026-01-02', archived_at:'2026-02-01' }]
  fixtures.__orders = []
  r = await call(h,'admin','global-cloud-operations/debtors'); ok('ops debtors skip archived shipments', r.status===200 && r.body.data.length===1 && r.body.data[0].balance_due===60 && r.body.data[0].shipments===1, JSON.stringify(r.body))
  ok('ops debtors page in a stable order', orderedById(), JSON.stringify(fixtures.__orders))
  fixtures.__orders = []
  r = await call(h,'admin','global-cloud-operations/customer-balance?customer=GC-1001'); ok('ops customer balance skips archived shipments', r.status===200 && r.body.balance.outstanding_on_shipments===60 && r.body.shipments.length===1, JSON.stringify(r.body))
  ok('ops customer balance pages in a stable order', orderedById(), JSON.stringify(fixtures.__orders))
  fixtures.__orders = []
  r = await call(h,'admin','global-cloud-operations/summary?date=2026-12-10'); ok('ops summary pages in a stable order', r.status===200 && orderedById(), JSON.stringify(fixtures.__orders))
  fixtures.shipments = saved; fixtures.customer_directory = savedD }

const create = (role) => call(h, role, 'global-cloud-operations/create-shipment', { method:'POST', headers:{ 'content-type':'application/json' }, body: JSON.stringify({ tracking_id:'TRK-NEW-1', gc_code:'GC-1001' }) })
for (const role of ['driver','delivery']) { r = await create(role); ok(`ops ${role} cannot create shipments`, r.status===403, JSON.stringify(r)) }
for (const role of ['operations','warehouse','admin']) { r = await create(role); ok(`ops ${role} can create shipments`, r.status===201, JSON.stringify(r)) }
// a shipment created by a branch-limited user carries that branch so the creator can find it again
const created = (role) => { fixtures.__writes = []; return create(role).then(() => fixtures.__writes.find(w=>w.table==='shipments'&&w.op==='insert')?.v) }
{ const v = await created('warehouse_uae'); ok('create-shipment by warehouse_uae stores branch dubai', v?.branch==='dubai', JSON.stringify(v)) }
{ const v = await created('wh-erbil'); ok('create-shipment by a branch-limited user stores that branch', v?.branch==='erbil', JSON.stringify(v)) }
{ const v = await created('admin'); ok('create-shipment by admin leaves the branch unset', v && !('branch' in v), JSON.stringify(v)) }

// ---- staff-shipment-editor
h = await load('staff-shipment-editor')
const post = (role,data)=>call(h,role,'staff-shipment-editor',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'update',data})})
r = await post('driver',{id:'1'}); ok('editor driver 403', r.status===403)
r = await post('finance',{id:'1'}); ok('editor finance 403', r.status===403)
r = await post('wh-erbil',{id:'2'}); ok('editor branch scope 403 (dubai shipment)', r.status===403, JSON.stringify(r))
r = await post('wh-erbil-unset',{id:'2'}); ok('editor: warehouse_erbil with no branch still cannot edit a dubai shipment', r.status===403, JSON.stringify(r))
r = await post('warehouse_uae',{id:'1'}); ok('editor: warehouse_uae ("all") cannot edit an erbil shipment', r.status===403, JSON.stringify(r))
r = await post('warehouse_uae',{id:'3'}); ok('editor: branch-limited staff cannot edit a shipment without a branch', r.status===403, JSON.stringify(r))
r = await post('warehouse_uae',{id:'2',notes:'ok'}); ok('editor: warehouse_uae can edit a dubai shipment', r.status===200, JSON.stringify(r))
r = await post('delivery',{id:'1'}); ok('editor: delivery cannot edit a shipment that is not assigned to them', r.status===403, JSON.stringify(r))
r = await post('delivery',{id:'2',notes:'left at gate'}); ok('editor: delivery can edit their assigned shipment', r.status===200, JSON.stringify(r))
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

// ---- customer-self: quote requests the rate card refuses are input errors (422), not server errors
h = await load('customer-self')
fixtures.customer_directory = [{ id:'cd-1', code:'GC-1', gc_code:'GC-1', name:'Customer', auth_user_id:'cust-1', is_active:true }]
const quote = (data) => call(h, 'cust-1', 'customer-self', { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({ action:'request_quote', data:{ origin_key:'dubai', dest_key:'Erbil', transport_mode:'land', weight_kg:10, cargo_description:'boxes', ...data } }) })
const triggerError = (message) => ({ table:'quote_requests', error:{ code:'P0001', details:null, hint:null, message } })
fixtures.__insertError = triggerError('Unsupported Dubai Land product category')
r = await quote({ product_type:'General Cargo (No Battery/Screen)' })
ok('customer quote: a product the route has no rate for -> 422 with a clear message', r.status===422 && r.body.code==='UNSUPPORTED_PRODUCT_FOR_ROUTE' && /نرخی دیاریکراوی نییە/.test(r.body.error), JSON.stringify(r))
fixtures.__insertError = triggerError('USA is configured for Air only')
r = await quote({ origin_key:'usa', transport_mode:'land' })
ok('customer quote: a transport mode the origin does not offer -> 422', r.status===422 && r.body.code==='UNSUPPORTED_ROUTE', JSON.stringify(r))
fixtures.__insertError = triggerError('Weight is required for UAE cargo')
r = await quote({ product_type:'Shoes & Clothes' })
ok('customer quote: a missing weight reported by the rate card -> 422', r.status===422 && r.body.code==='INVALID_QUANTITY', JSON.stringify(r))
fixtures.__insertError = triggerError('No active rate configured for the requested route/category (dubai_erbil_land_shoes_clothes).')
r = await quote({ product_type:'Shoes & Clothes' })
ok('customer quote: a missing rate-card row stays a masked server error', r.status===500 && !JSON.stringify(r.body).includes('dubai_erbil'), JSON.stringify(r))
fixtures.__insertError = { table:'quote_requests', error:{ code:'23505', message:'Unsupported Dubai Land product category' } }
r = await quote({ product_type:'Shoes & Clothes' })
ok('customer quote: only raised rule errors (P0001) are mapped', r.status===500, JSON.stringify(r))
delete fixtures.__insertError
fixtures.quote_requests = [{ id:'q-1' }]; fixtures.__writes = []
r = await quote({ origin_key:'china', transport_mode:'air', product_type:'General Cargo (No Battery/Screen)' })
{ const w = fixtures.__writes.find(x=>x.table==='quote_requests'&&x.op==='insert')?.v
  ok('customer quote: "General Cargo (No Battery/Screen)" is not battery cargo and needs no MSDS', r.status===201 && w?.has_battery===false && w?.has_liquid===false && w?.msds_provided===false, JSON.stringify({r, w})) }
fixtures.__writes = []
r = await quote({ origin_key:'dubai', transport_mode:'land', product_type:'Shoes & Clothes', cargo_description:'جل، بێ باتری' })
ok('customer quote: "بێ باتری" (no battery) in the description is not battery cargo', r.status===201, JSON.stringify(r))
r = await quote({ origin_key:'china', transport_mode:'air', product_type:'Battery' })
ok('customer quote: real battery cargo still needs an MSDS file', r.status===400 && r.body.code==='MSDS_REQUIRED', JSON.stringify(r))
r = await quote({ origin_key:'china', transport_mode:'air', product_type:'General Cargo (No Battery/Screen)', cargo_description:'10 power banks' })
ok('customer quote: a battery named in the description still needs an MSDS file', r.status===400 && r.body.code==='MSDS_REQUIRED', JSON.stringify(r))
fixtures.quote_requests = []; fixtures.customer_directory = []

// ---- retired stubs
for (const n of ['rapid-responder','staff-v5-data']) { h = await load(n); const res = await h(new Request('https://x.test/f',{headers:{Authorization:'Bearer x'}})); const b = await res.json(); ok(`${n} returns 410`, res.status===410 && b.code==='endpoint_retired') }
fs.rmSync(OUT, { recursive: true, force: true })
console.log(failc ? `${failc} staff-function behaviour check(s) failed (${pass} passed)` : `Staff function behaviour: ${pass} checks passed`)
process.exit(failc ? 1 : 0)
