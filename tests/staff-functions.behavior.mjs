import {linkAssurance} from './support/assurance.mjs'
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
let lastModule = null   // the exports of the function loaded last (pure helpers are tested directly)
globalThis.Deno = { env:{ get:k=>env[k] }, serve:(fn)=>{ handler = fn } }
async function load(name) {
  const src = fs.readFileSync(path.join(ROOT, `supabase/functions/${name}/index.ts`), 'utf8')
  const diag = ts.transpileModule(src, { reportDiagnostics:true, compilerOptions:{ target:'ES2022', module:'ES2022' } })
  if (diag.diagnostics?.length) throw new Error(name + ' syntax: ' + diag.diagnostics.map(d=>ts.flattenDiagnosticMessageText(d.messageText,'\n')).join('; '))
  const js = linkAssurance(diag.outputText).replace(/from 'npm:@supabase\/supabase-js@2'|from "npm:@supabase\/supabase-js@2"/, `from '${STUB_URL}'`)
  const file = path.join(OUT, `${name}.mjs`)
  fs.writeFileSync(file, js)
  lastModule = await import(`${pathToFileURL(file).href}?${Date.now()}`)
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
{
  const me='10000000-1111-4222-8333-111111111111'
  const other='20000000-1111-4222-8333-111111111111'
  const owned=me+'/profile-1.jpg'
  fixtures.staff.push({...staff('warehouse'),id:me})
  const avatar=async key=>{
    fixtures.__signed=[]
    fixtures.staff_profiles=[{staff_id:me,avatar_key:key}]
    return call(h,me,'staff-command-v5?kind=profile')
  }
  for(const key of [owned,'staff/'+me+'/old.webp']){
    const result=await avatar(key)
    ok('profile signs only own key including legacy directory',result.status===200 && result.body?.profile?.avatar_url==='https://signed.test/avatars/'+key && fixtures.__signed.join()===key)
  }
  for(const key of [other+'/profile.jpg','staff/'+other+'/old.webp',me+'/../'+other+'/profile.png',me+'/%2e%2e/test.png',me+'/book.xlsx','archive.zip','profile.jpg']){
    const result=await avatar(key)
    ok('foreign or invalid key cannot mint an avatar link',result.status===200 && result.body?.profile?.avatar_url===null && !fixtures.__signed.length)
  }
  fixtures.__signError='do not reveal the error'
  const fallback=await avatar(owned)
  ok('a storage failure keeps the profile usable without a public fallback',fallback.status===200 && fallback.body.profile.avatar_url===null)
  delete fixtures.__signError
  const savePhoto=async (bytes,type)=>{
    const form=new FormData()
    form.set('avatar',new Blob([bytes],{type}),'Original-file-name.png')
    return call(h,me,'staff-command-v5?action=profile_update',{method:'POST',body:form})
  }
  fixtures.__uploads=[];fixtures.__writes=[]
  for (const [bytes,kind] of [['wrong','image/png'],['<svg/>','image/svg+xml'],['','image/webp'],[new Uint8Array(5*1024*1024+1),'image/jpeg']]){
    const result=await savePhoto(bytes,kind)
    ok('unsupported profile content never reaches the bucket',result.status===400 && !fixtures.__uploads.length && !fixtures.__writes.length)
  }
  const result=await savePhoto(fs.readFileSync(path.join(ROOT,'logo-icon-192.png')),'image/png')
  const stored=fixtures.__uploads[0]
  ok('private upload uses an opaque name below the owner directory',result.status===200 && stored?.bucket==='avatars' &&
    stored.path.startsWith(me+'/profile-') && stored.path.endsWith('.png') && !stored.path.includes('Original') &&
    fixtures.__writes.some(w=>w.table==='staff_profiles' && w.v.avatar_key===stored.path))
  const savedPhoto=fixtures.__writes.find(w=>w.table==='staff_profiles')?.v
  ok('a photo update preserves the saved language and time zone',savedPhoto && !('locale' in savedPhoto) && !('timezone' in savedPhoto))
  fixtures.staff.pop();fixtures.staff_profiles=[{id:1}];fixtures.__uploads=[];fixtures.__writes=[];fixtures.__signed=[]
}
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

// ---- cargo-loads (بار): roles, money fields, Dubai receipt, Erbil arrival, prices
h = await load('cargo-loads')
{
  const { cartonProgress } = lastModule
  const parcels = (n, scanned) => Array.from({ length:n }, (_, i) => ({ tracking_number:'JTE30000000000' + i, kind:'carrier', erbil_scanned_at:i < scanned ? '2026-12-14T10:00:00Z' : null }))
  let c = cartonProgress({ boxes:0, pieces:200 }, parcels(200, 1))
  ok('carton progress: a line counted in pieces expects every registered parcel', c.expected===200 && c.in_erbil===1 && c.missing===199 && c.complete===false, JSON.stringify({ ...c, not_scanned:c.not_scanned.length }))
  c = cartonProgress({ boxes:0, pieces:3 }, parcels(3, 3)); ok('carton progress: pieces line complete once every parcel is scanned', c.expected===3 && c.complete===true, JSON.stringify(c))
  c = cartonProgress({ boxes:5, pieces:0 }, parcels(2, 1)); ok('carton progress: counted cartons still set the target', c.expected===5 && c.unlabelled===3 && c.missing===4 && !c.complete, JSON.stringify(c))
  c = cartonProgress({ boxes:2, pieces:0 }, parcels(3, 3)); ok('carton progress: more scans than counted cartons raise the target', c.expected===3 && c.complete===true, JSON.stringify(c))
  c = cartonProgress({ boxes:0, pieces:4 }, []); ok('carton progress: a line without codes expects nothing to scan', c.expected===0 && !c.complete, JSON.stringify(c))
}
{
const L1='11111111-1111-4111-8111-111111111111', L2='22222222-2222-4222-8222-222222222222', L3='33333333-3333-4333-8333-333333333333'
const IT1='44444444-4444-4444-8444-444444444444', IT2='55555555-5555-4555-8555-555555555555', C1='66666666-6666-4666-8666-666666666666'
const L4='77777777-7777-4777-8777-777777777777', IT3='88888888-8888-4888-8888-888888888888'
const savedDir = fixtures.customer_directory
const savedStaff = fixtures.staff
fixtures.staff = [...savedStaff, { ...staff('warehouse_china', 'china'), id:'wh-china' }, { ...staff('warehouse'), id:'wh-usa', branch:'usa' }]
const barcodeId = '99999999-9999-4999-8999-999999999999'
const onLine = item => fixtures.cargo_parcels.filter(p => p.item_id===item.id && p.load_id===item.load_id)
Object.defineProperty(fixtures,'gc_cargo_packing_rows',{configurable:true,get:() => fixtures.cargo_parcels})
Object.defineProperty(fixtures,'gc_erbil_receipt_lines',{configurable:true,get:() => fixtures.cargo_load_items.map(item => {
  const c = lastModule.cartonProgress(item,onLine(item))
  return {...item,expected:c.expected,registered:c.registered,scanned:c.in_erbil,delivered:c.delivered,
    physical_boxes:c.physical_boxes??item.boxes,packed_parcels:c.packed_parcels||0,packed_cartons:c.packed_cartons||0,
    shared:c.shared||0,pending_packed:c.not_scanned.filter(p=>p.kind==='packed').length}
})})
// Changes already sent to the line, as the database would see them.
const lineWrites = () => Object.assign({}, ...fixtures.__writes.filter(w => w.table==='cargo_load_items' && w.op==='update').map(w => w.v))
const reset = () => {
  fixtures.exchange_rates = [{id:IT1,base_currency:'USD',quote_currency:'IQD',is_active:true,
    source:'auto:TNFX/IQD',market_checked_at:new Date().toISOString(),rate:1680,usd_to_iqd:1680}]
  fixtures.cargo_loads = [
    { id:L1, load_code:'54', loading_pass:1, status:'receiving', origin:'dubai', mode:'land', billing_unit:'kg', fx_iqd_per_usd:1680, carrier_name:'DARGUL', carrier_rates:{ SHEIN:1.25 }, opened_at:'2026-12-10' },
    { id:L2, load_code:'53', status:'arrived', origin:'dubai', mode:'land', billing_unit:'kg', fx_iqd_per_usd:1680, carrier_name:'DARGUL', carrier_rates:{ SHEIN:1.25 }, opened_at:'2026-12-01' },
    { id:L3, load_code:'48-52', status:'closed', origin:'dubai', mode:'land', billing_unit:'kg', fx_iqd_per_usd:1650, carrier_name:'DARGUL', carrier_rates:{}, opened_at:'2026-11-01' },
    { id:L4, load_code:'CN-SEA-1', loading_pass:1, status:'receiving', origin:'china', mode:'sea', billing_unit:'cbm', fx_iqd_per_usd:1680, carrier_name:'SEA FREIGHT', carrier_rates:{}, opened_at:'2026-12-08' },
  ]
  fixtures.cargo_load_items = [
    { id:IT1, load_id:L2, directory_customer_id:C1, gc_code:'GC-1001', customer_label:'Ahmad', item_type:'SHEIN', boxes:3, pieces:15, weight_kg:10, rate_usd_per_kg:1.5, amount_usd:15, dubai_photos:[{ path:'cargo/l2/a.jpg' }], erbil_photos:[{ path:'cargo/l2/e.jpg' }], erbil_arrived_at:'2026-12-09T10:00:00Z', payment_status:'unpaid', delivered_at:null },
    { id:IT2, load_id:L2, directory_customer_id:null, gc_code:null, customer_label:'HIPER', item_type:'IHERB', boxes:1, pieces:0, weight_kg:2, rate_usd_per_kg:10, amount_usd:20, dubai_photos:[], erbil_photos:[], erbil_arrived_at:null, payment_status:'unpaid', delivered_at:null },
    { id:IT3, load_id:L4, directory_customer_id:C1, gc_code:'GC-1001', customer_label:'Ahmad', item_type:'GENERAL', boxes:20, pieces:0, weight_kg:500, cbm:2, billing_unit:'cbm', rate_usd_per_kg:180, amount_usd:360, dubai_photos:[], erbil_photos:[], erbil_arrived_at:'2026-12-10T00:00:00Z', payment_status:'unpaid', delivered_at:null },
  ]
  fixtures.cargo_packed_cartons = []
  fixtures.cargo_parcels = [{ id:'test-carrier', kind:'carrier', tracking_number:'JTE111222333', carrier:'J&T', load_id:L2, item_id:IT1, gc_code:'GC-1001', received_on:'2026-12-01', read_method:'barcode', created_at:'2026-12-01T09:00:00Z' }]
  fixtures.gc_erbil_handover_batches_v1 = [{load_id:L2,item_id:IT1,items:[IT1],stage:'decision'}]
  fixtures.gc_erbil_handover_totals_v1 = [{ load_id:L2, ready_lines:0, decision_lines:0, held_lines:0, assigned_lines:0, review_lines:1 }]
  fixtures.gc_erbil_load_totals = [{ load_id:L2, cartons_expected:4,cartons_registered:1,cartons_in_erbil:0,cartons_delivered:0,carton_lines_complete:0,carton_lines_unknown:0, lines:2, customers:2, boxes:4, pieces:15, weight_kg:12, amount_usd:35, arrived_lines:1, delivered_lines:0, paid_lines:0 }]
  fixtures.cargo_rate_card = [
    { origin:'dubai', mode:'land', item_type:'SHEIN', sell_usd_per_kg:1.5, carrier_usd_per_kg:1.25, sort_order:10, is_active:true },
    { origin:'dubai', mode:'land', item_type:'IHERB', sell_usd_per_kg:10, carrier_usd_per_kg:8, sort_order:40, is_active:true },
    { origin:'china', mode:'sea', item_type:'GENERAL', sell_usd_per_kg:180, carrier_usd_per_kg:120, sort_order:10, is_active:true },
    { origin:'dubai', mode:'sea', item_type:'GENERAL', sell_usd_per_kg:90, carrier_usd_per_kg:60, sort_order:10, is_active:true },
    { origin:'dubai', mode:'air', item_type:'SHEIN', sell_usd_per_kg:4, carrier_usd_per_kg:3, sort_order:10, is_active:true },
  ]
  fixtures.cargo_customer_rates = [{ directory_customer_id:C1, origin:'dubai', mode:'land', item_type:'SHEIN', sell_usd_per_kg:1.25 }, { directory_customer_id:C1, origin:'dubai', mode:'air', item_type:'SHEIN', sell_usd_per_kg:3.5 }]
  fixtures.customer_directory = [{ id:C1, gc_code:'GC-1001', normalized_gc_code:'GC-1001', code:'GC-1001', name:'Ahmad', whatsapp_phone:'+9647500000000', whatsapp_group_name:'GC-1001 Ahmad', auth_user_id:'cust-user-1', is_active:true }]
  fixtures.staff_activity_log = []
  // customer_key is generated in the database: the directory id, or the upper-cased name.
  for (const i of fixtures.cargo_load_items) i.customer_key = i.directory_customer_id || String(i.customer_label).trim().toUpperCase()
  fixtures.cargo_payments = []
  fixtures.cargo_customer_balances = [
    { customer_key:C1, directory_customer_id:C1, gc_code:'GC-1001', customer_label:'Ahmad', lines:2, unpriced_lines:0, billed_usd:375, paid_usd:0, payments:0, due_usd:375, last_payment_on:null, oldest_unpaid_at:'2026-12-01T00:00:00Z' },
    { customer_key:'HIPER', directory_customer_id:null, gc_code:null, customer_label:'HIPER', lines:1, unpriced_lines:0, billed_usd:20, paid_usd:0, payments:0, due_usd:20, last_payment_on:null, oldest_unpaid_at:'2026-12-01T00:00:00Z' },
  ]
  fixtures.__writes = []; fixtures.__rpc = []; fixtures.__uploads = []; fixtures.__removed = []
  fixtures.__rpcResults = {
    cargo_receive_reviewed_v1: (a) => fixtures.__rpcResults.cargo_receive_line_v2(a),
    cargo_receive_line_v2: (a) => [{ id:'new-line', load_id:a.p_load_id, directory_customer_id:a.p_customer_id, gc_code:a.p_gc_code, customer_label:a.p_label, item_type:a.p_item_type, boxes:a.p_boxes, pieces:a.p_pieces, cbm:a.p_cbm, rate_usd_per_kg:a.p_rate_usd_per_kg, amount_usd:0, weight_kg:null, dubai_photos:a.p_photos, erbil_photos:[], payment_status:'unpaid' }],
    cargo_erbil_arrival_v2: (a) => { const it = { ...fixtures.cargo_load_items.find(i => i.id === a.p_item_id), ...lineWrites() }; const cbm = a.p_cbm ?? it.cbm ?? null; const unit = it.billing_unit || 'kg'; const w = a.p_weight_kg ?? it.weight_kg; return [{ ...it, weight_kg:w, cbm, amount_usd:Math.round((unit === 'cbm' ? cbm : w) * Number(it.rate_usd_per_kg) * 100) / 100, erbil_arrived_at:'2026-12-11T00:00:00Z' }] },
    cargo_erbil_scan_v2: a => {
      const p = fixtures.cargo_parcels.find(x => x.tracking_number === a.p_tracking)
      const load = fixtures.cargo_loads.find(l=>l.id===p.load_id), item = fixtures.cargo_load_items.find(i=>i.id===p.item_id)
      const pair = ({id,load_code})=>({id,load_code})
      if (a.p_expected_load && a.p_expected_load!==p.load_id && a.p_confirmed_load!==p.load_id)
        return {confirmation_required:true,tracking_number:p.tracking_number,parcel_id:barcodeId,
          expected_load:pair(fixtures.cargo_loads.find(l=>l.id===a.p_expected_load)),actual_load:pair(load)}
      const first = !p.erbil_scanned_at
      if (first) p.erbil_scanned_at = '2026-12-12T10:00:00Z'
      const cartons = lastModule.cartonProgress(item,onLine(item))
      const lines = fixtures.gc_erbil_receipt_lines.filter(r=>r.load_id===p.load_id)
      const expected = lines.reduce((v,r)=>v+r.expected,0), in_erbil = lines.reduce((v,r)=>v+r.scanned,0)
      return {parcel_id:barcodeId,tracking_number:p.tracking_number,kind:p.kind ?? 'carrier',carton_no:p.carton_no ?? null,carton_total:p.carton_total ?? null,
        erbil_scanned_at:p.erbil_scanned_at,first_scan:first,transport_arrived:false,item,load,cartons,
        load_cartons:{lines:lines.length,lines_unknown:lines.filter(r=>r.expected===0).length,lines_complete:lines.filter(r=>r.expected>0 && r.expected===r.scanned).length,expected,in_erbil,missing:expected-in_erbil}}
    },
    gc_receipt_deliver_v1: a=>a.p_pin==='01234567'?{items:fixtures.cargo_load_items.filter(i=>a.p_item===i.id).map(i=>({...i,delivered_at:'2026-12-12T11:00:00Z',delivery_photos:a.p_photos}))}:{mismatch:true},
    cargo_deliver_v1: (a) => fixtures.cargo_load_items.filter(i => a.p_item_ids.includes(i.id)).map(i => ({ ...i, delivered_at:'2026-12-12T11:00:00Z', delivery_receiver:a.p_receiver, delivery_driver:a.p_driver, delivery_photos:a.p_photos })),
    cargo_record_payment_v1: (a) => { const p = { id:'aaaaaaaa-0000-4000-8000-00000000000' + (fixtures.cargo_payments.length + 1), customer_key:a.p_customer_key, directory_customer_id:a.p_directory_customer_id, gc_code:a.p_gc_code, customer_label:a.p_customer_label,
      load_id:a.p_load_id, currency:a.p_currency, amount:a.p_amount, fx_iqd_per_usd:a.p_fx, amount_usd:a.p_currency === 'IQD' ? Math.round(a.p_amount / a.p_fx * 100) / 100 : a.p_amount, method:a.p_method, note:a.p_note,
      received_on:a.p_received_on, cash_source_ref:a.p_method === 'cash' ? 'cargo-pay-x' : null, created_by:a.p_actor, created_at:'2026-12-12T12:00:00Z', voided_at:null, void_reason:null, voided_by:null }
      fixtures.cargo_payments.push(p); return p },
    cargo_void_payment_v1: (a) => { const p = fixtures.cargo_payments.find(x => x.id === a.p_payment_id); Object.assign(p, { voided_at:'2026-12-12T13:00:00Z', void_reason:a.p_reason, voided_by:a.p_actor }); return p },
  }
}
const get = (role, q) => call(h, role, 'cargo-loads?' + q)
const post = (role, body) => call(h, role, 'cargo-loads', { method:'POST', headers:{ 'content-type':'application/json' }, body: JSON.stringify(body) })
const photo = (name='box.jpg', type='image/jpeg', size=10) => new File([new Uint8Array(size)], name, { type })
const multipart = (role, fields, photos=[]) => {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) f.append(k, String(v))
  for (const p of photos) f.append('photos', p)
  return call(h, role, 'cargo-loads', { method:'POST', body: f })
}
reset()

// Warehouse inventory is an independent, paged, read-only projection.
{
  const stock = (params, role='warehouse_uae') => get(role, 'view=warehouse&'+params)
  for (const invalid of ['place=erbil','place=erbil&origin=toString','place=__proto__','place=dubai&origin=china','place=china&after=x','place=usa&line=x']) {
    r = await stock(invalid)
    ok('warehouse rejects invalid scope/cursor '+invalid, r.status===400)
  }
  r = await stock('place=dubai','nobody')
  ok('warehouse still requires an active staff identity', r.status===403)
  r = await stock('place=dubai')
  ok('warehouse distinguishes a branch with only empty intake loads from a branch with no history',
    r.status===200 && r.body.loads.length===1 && r.body.loads[0].id===L1 && !r.body.items.length && r.body.has_dispatched===true)
  fixtures.cargo_load_items[2].dubai_photos=['private-one','private-two']
  fixtures.cargo_load_items[2].dubai_received_dates=['2026-11-01','2026-12-03']
  fixtures.cargo_load_items[2].notes='private notes'
  r = await stock('place=china','wh-china')
  ok('warehouse reads only open loads for its source and sends a photo count, last receipt and volume',
    r.status===200 && r.body.loads.length===1 && r.body.loads[0].id===L4 && r.body.items.length===1 &&
    r.body.items[0].load_id===L4 && r.body.items[0].received_at==='2026-12-03' && r.body.items[0].dubai_photo_count===2 && r.body.items[0].cbm===2)
  ok('warehouse table never sends photos, notes, addresses or prices', !/private|photos|notes|receiver|amount_usd|carrier_rates|rate_usd|phone|payment_status/.test(JSON.stringify(r.body)))
  fixtures.cargo_loads[1].status='shipped'
  fixtures.cargo_load_items[0].erbil_arrived_at=null
  fixtures.cargo_load_items[0].erbil_photos=['private']
  fixtures.cargo_parcels[0].erbil_scanned_at='2026-12-15'
  Object.assign(fixtures.gc_erbil_load_totals[0],{cartons_in_erbil:1,arrived_lines:0})
  // The older handover had no scan. It must not offset today's first scan.
  const withCarrier = new Set()
  Object.defineProperty(fixtures,'gc_erbil_stock_lines',{configurable:true,get:() =>
    fixtures.gc_erbil_receipt_lines.filter(i => !i.delivered_at && !withCarrier.has(i.id))})
  fixtures.gc_erbil_stock_totals=[{ ...fixtures.gc_erbil_load_totals[0], cartons_delivered:1, stock_cartons:1 }]
  r = await stock('place=erbil&origin=dubai','warehouse_erbil')
  ok('Erbil includes the first physical scan without a line weigh-in and leaves unscanned lines out',
    r.status===200 && r.body.loads.length===1 && r.body.loads[0].receipt_status==='partial' && r.body.loads[0].stock_cartons===1 &&
    r.body.items.length===1 && r.body.items[0].id===IT1 && r.body.items[0].cartons_in_erbil===1 &&
    r.body.items[0].erbil_photo_count===1 && !/private|payment_status|amount_usd/.test(JSON.stringify(r.body)))
  fixtures.cargo_load_items[0].payment_status='paid'
  r = await stock('place=erbil&origin=dubai','admin')
  ok('money staff see only payment status in the Erbil stock overview',
    r.body.items[0]?.payment_status==='paid' && !/amount_usd|rate_usd|photos|private/.test(JSON.stringify(r.body)))
  withCarrier.add(IT1)
  fixtures.gc_erbil_stock_totals[0].stock_cartons=0
  r = await stock('place=erbil&origin=dubai','warehouse_erbil')
  ok('a local carrier has custody, but the historical scan still counts toward receipt',
    r.status===200 && !r.body.items.length && r.body.loads[0].stock_cartons===0 && r.body.loads[0].cartons_in_erbil===1)
  withCarrier.clear()
  fixtures.gc_erbil_stock_totals[0].stock_cartons=1
  r = await stock('place=erbil&origin=dubai','warehouse_erbil')
  ok('returned goods reappear in Erbil without another receipt scan',
    r.status===200 && r.body.items.length===1 && r.body.items[0].id===IT1 && r.body.loads[0].stock_cartons===1)
  fixtures.cargo_parcels[0].delivered_at='2026-12-16'
  fixtures.gc_erbil_load_totals[0].cartons_delivered=1
  fixtures.gc_erbil_stock_totals[0].stock_cartons=0
  r = await stock('place=erbil&origin=dubai','warehouse_erbil')
  ok('a fully handed-over line never reappears just because the load is still active',
    r.body.items.length===0 && r.body.loads[0].stock_cartons===0)
  fixtures.gc_erbil_stock_totals[0].stock_cartons=null
  r = await stock('place=erbil&origin=dubai','warehouse_erbil')
  ok('an incomplete physical count is never presented as zero', r.status>=500 && !r.body.loads)
  delete fixtures.gc_erbil_stock_totals
  delete fixtures.gc_erbil_stock_lines
  fixtures.__dbError='gc_erbil_receipt_lines'
  r = await stock('place=dubai')
  delete fixtures.__dbError
  ok('warehouse database failure cannot be mistaken for empty stock or leak SQL', r.status>=500 && !/secret_table|items/.test(JSON.stringify(r.body)))
  ok('no inventory lookup creates an operational record', !fixtures.__writes.length && !fixtures.__rpc.length)

  // More than the recent-load limit, more than one batch of active loads
  // and more than the PostgREST page limit inside the first load.
  const guid = n => 'aaaaaaaa-1111-4111-8111-'+String(n).padStart(12,'0')
  fixtures.cargo_loads = Array.from({length:253}, (_,i)=>({...fixtures.cargo_loads[0], id:guid(i),
    load_code:String(i), status:i<211?'closed':'receiving'}))
  fixtures.cargo_load_items = Array.from({length:1002}, (_,i)=>({...fixtures.cargo_load_items[0],id:guid(i+1000),load_id:guid(i===1001?252:211)}))
  const allItems=[], allLoads=new Set()
  let query='place=dubai', pages=0
  while (++pages<=6) {
    const {body} = await stock(query)
    allItems.push(...body.items.map(i=>i.id))
    for (const l of body.loads) allLoads.add(l.id)
    if (!body.next) break
    query='place=dubai'+(body.next.line?'&line='+body.next.line:'')+(body.next.after?'&after='+body.next.after:'')
  }
  ok('warehouse finds older active loads and traverses both cursors with no omissions or double counts',
    pages===4 && allLoads.size===42 && allItems.length===1002 && new Set(allItems).size===1002 && allItems.at(-1)===guid(2001))
  reset()
}

// list and detail: money fields only for money roles
for (const role of ['super_admin','admin','accountant','finance','operations','warehouse','warehouse_uae','warehouse_erbil','delivery','driver']) {
  r = await get(role, 'view=loads'); ok(`cargo ${role} can list loads`, r.status===200 && r.body.loads.length===4, JSON.stringify(r).slice(0,300))
  const money = ['super_admin','admin','accountant','finance'].includes(role)
  ok(`cargo ${role} ${money ? 'sees' : 'does not see'} load amounts`, r.body.loads.every(l => ('amount_usd' in l) === money && ('fx_iqd_per_usd' in l) === money), JSON.stringify(r.body.loads[1]))
}
r = await get('finance', `view=load&id=${L2}`)
ok('cargo load detail: profit is kg × carrier price against customer amounts', r.status===200 && r.body.summary.total.amount_usd===35 && r.body.summary.total.carrier_cost_usd===28.5 && r.body.summary.total.profit_usd===6.5 && r.body.summary.total.amount_iqd===58800, JSON.stringify(r.body.summary))
ok('cargo load detail: a type without a load carrier price falls back to the price list', r.body.summary.types.find(t=>t.item_type==='IHERB')?.carrier_usd_per_kg===8, JSON.stringify(r.body.summary.types))
r = await get('warehouse_erbil', `view=load&id=${L2}`)
ok('cargo load detail for field staff has no prices, amounts or profit', r.status===200 && r.body.items.every(i => !('rate_usd_per_kg' in i) && !('amount_usd' in i)) && !('profit_usd' in r.body.summary.total) && !('amount_usd' in r.body.summary.total) && r.body.summary.types.every(t => !('amount_usd' in t)), JSON.stringify(r.body))
r = await get('warehouse_uae', `view=item&id=${IT1}`)
ok('cargo line: photos come back as signed URLs', r.status===200 && r.body.dubai_photos[0]?.startsWith('https://signed.test/warehouse-receipts/cargo/l2/a.jpg') && r.body.erbil_photos.length===1, JSON.stringify(r.body))
ok('cargo line: WhatsApp text for field staff carries no price', !/\$|IQD/.test(r.body.whatsapp_text) && r.body.whatsapp_text.includes('GC-1001'), r.body.whatsapp_text)
r = await get('accountant', `view=item&id=${IT1}`)
ok('cargo line: WhatsApp text for money roles carries the amount in $ and IQD', r.body.whatsapp_text.includes('15$') && r.body.whatsapp_text.includes('25,200 IQD'), r.body.whatsapp_text)
r = await get('warehouse_uae', 'view=rates'); ok('cargo price list for field staff is type names only', r.status===200 && r.body.types.length===2 && r.body.types.every(t => Object.keys(t).join()==='item_type') && !('customer_rates' in r.body), JSON.stringify(r.body))
r = await get('accountant', 'view=rates'); ok('cargo price list for accountants has prices and customer prices', r.body.types[0].sell_usd_per_kg===1.5 && r.body.customer_rates[0]?.gc_code==='GC-1001', JSON.stringify(r.body))
r = await get('warehouse_uae', 'view=customer&code=gc 1001'); ok('cargo customer lookup accepts a loosely typed GC code', r.status===200 && r.body.customer?.gc_code==='GC-1001' && r.body.customer.has_account===true && !('rates' in r.body.customer), JSON.stringify(r.body))
r = await get('warehouse_uae', 'view=customer&code=1001'); ok('cargo customer lookup accepts the bare number', r.body.customer?.id===C1, JSON.stringify(r.body))
for (const typed of ['GC_1001', 'G.C-1001', 'CG-1001', 'cg1001', 'GC-01001', '01001', 'gc--1001', 'GC #1001', 'GC/1001', '١٠٠١', 'GC-۱۰۰۱']) {
  r = await get('warehouse_uae', 'view=customer&code=' + encodeURIComponent(typed)); ok(`cargo customer lookup finds a code typed as ${typed}`, r.status===200 && r.body.customer?.id===C1, JSON.stringify(r.body))
}
r = await get('warehouse_uae', 'view=customer&code=GC-1002'); ok('cargo customer lookup does not stretch to a neighbouring code', r.status===200 && r.body.customer===null, JSON.stringify(r.body))

// Dubai receipt
reset()
r = await multipart('warehouse_uae', { action:'dubai_receive', load_id:L1, gc_code:'gc-1001', item_type:'shine', boxes:2, pieces:12, received_on:'2026-12-11' }, [photo(), photo('b.png','image/png')])
{ const a = fixtures.__rpc.find(x => x.name==='cargo_receive_line_v2')?.args
  ok('cargo dubai receipt is accepted for Dubai staff', r.status===200, JSON.stringify(r))
  ok('cargo dubai receipt sends the customer, the cleaned type and the customer price', a?.p_customer_id===C1 && a.p_gc_code==='GC-1001' && a.p_item_type==='SHEIN' && a.p_boxes===2 && a.p_pieces===12 && a.p_rate_usd_per_kg===1.25 && a.p_received_on==='2026-12-11', JSON.stringify(a))
  ok('cargo dubai receipt one by one sends no scan id', a && !('p_session' in a), JSON.stringify(a))
  ok('cargo dubai photos are stored privately under the load', a?.p_photos?.length===2 && fixtures.__uploads.every(u => u.bucket==='warehouse-receipts' && u.path.startsWith(`cargo/${L1}/dubai/2026-12-11/`)), JSON.stringify(fixtures.__uploads))
  const n = fixtures.__writes.find(w => w.table==='customer_notifications')?.v
  ok('cargo dubai receipt notifies the customer in the portal', n?.customer_user_id==='cust-user-1' && n.kind==='cargo_dubai_received' && n.action_url==='/#cargo' && n.body.includes('بار \u206654\u2069'), JSON.stringify(n))
  ok('cargo dubai receipt returns WhatsApp text and no price for field staff', /GC-1001/.test(r.body.whatsapp_text) && /کارتۆن: 2/.test(r.body.whatsapp_text) && !('rate_usd_per_kg' in r.body.item), JSON.stringify(r.body))
  ok('cargo dubai receipt is written to the staff activity log', fixtures.__writes.some(w => w.table==='staff_activity_log' && w.v.action==='cargo.dubai_received'), JSON.stringify(fixtures.__writes)) }
reset(); r = await multipart('warehouse_uae', { action:'dubai_receive', load_id:L1, customer_label:'HIPER CO', item_type:'iherb', boxes:1 })
{ const a = fixtures.__rpc.find(x => x.name==='cargo_receive_line_v2')?.args
  ok('cargo walk-in sender without GC code uses the price list', r.status===200 && a?.p_customer_id===null && a.p_gc_code===null && a.p_label==='HIPER CO' && a.p_rate_usd_per_kg===10, JSON.stringify([r, a])) }
for (const [who, want] of [['ops-dubai',200],['super_admin',200],['warehouse_erbil',403],['wh-erbil',403],['delivery',403],['driver',403],['finance',403],['accountant',403]]) {
  reset(); r = await multipart(who, { action:'dubai_receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:1 })
  ok(`cargo dubai receipt by ${who} -> ${want}`, r.status===want, JSON.stringify(r))
}
reset(); r = await multipart('warehouse_uae', { action:'dubai_receive', load_id:L2, gc_code:'GC-1001', item_type:'SHEIN', boxes:1 }, [photo()])
ok('cargo receipt into a load that left Dubai is refused (409, load_not_receiving) before any upload', r.status===409 && r.body?.code==='load_not_receiving' && !fixtures.__uploads.length, JSON.stringify(r))
reset(); r = await multipart('warehouse_uae', { action:'dubai_receive', load_id:L1, gc_code:'GC-9999', item_type:'SHEIN', boxes:1 }, [photo()])
ok('cargo receipt for an unknown GC code is refused (404) before any upload', r.status===404 && !fixtures.__uploads.length, JSON.stringify(r))
reset(); r = await multipart('warehouse_uae', { action:'dubai_receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:1 }, [photo('x.gif','image/gif')])
ok('cargo receipt with a non-image file is refused', r.status===400 && !fixtures.__uploads.length, JSON.stringify(r))
reset(); r = await multipart('warehouse_uae', { action:'dubai_receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:1 }, Array.from({ length:9 }, () => photo()))
ok('cargo receipt with more than 8 photos is refused', r.status===400 && !fixtures.__uploads.length, JSON.stringify(r))
reset(); r = await multipart('warehouse_uae', { action:'dubai_receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:0, pieces:0 })
ok('cargo receipt without boxes or pieces is refused', r.status===400, JSON.stringify(r))
reset(); r = await multipart('warehouse_uae', { action:'dubai_receive', load_id:L1, gc_code:'GC-1001', item_type:'<script>', boxes:1 })
ok('cargo receipt with an invalid goods type is refused', r.status===400, JSON.stringify(r))
reset(); fixtures.__rpcError = 'cargo_load_not_receiving'
r = await multipart('warehouse_uae', { action:'dubai_receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:1 }, [photo()])
ok('cargo receipt refused by the database removes the uploaded photos', r.status===409 && r.body?.code==='load_not_receiving' && fixtures.__removed.length===1 && fixtures.__removed[0]===fixtures.__uploads[0].path, JSON.stringify([r, fixtures.__removed]))
delete fixtures.__rpcError
reset(); fixtures.__uploadError = 'storage down'
r = await multipart('warehouse_uae', { action:'dubai_receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:1 }, [photo()])
ok('cargo receipt whose photo upload fails records nothing', r.status===502 && !fixtures.__rpc.some(x => ['cargo_receive_line_v2','cargo_receive_reviewed_v1'].includes(x.name)) && !/storage down/.test(JSON.stringify(r.body)), JSON.stringify(r))
delete fixtures.__uploadError

// Erbil arrival
reset(); r = await multipart('warehouse_uae', { action:'erbil_arrive', item_id:IT1, weight_kg:12 }, [photo()])
ok('cargo erbil arrival by Dubai staff is refused', r.status===403 && !fixtures.__uploads.length, JSON.stringify(r))
reset(); r = await multipart('warehouse_erbil', { action:'erbil_arrive', item_id:IT1, weight_kg:'12,5' }, [photo()])
{ const a = fixtures.__rpc.find(x => x.name==='cargo_erbil_arrival_v2')?.args
  const n = fixtures.__writes.find(w => w.table==='customer_notifications')?.v
  ok('cargo erbil arrival records the weight (comma decimal accepted) and photos', r.status===200 && a?.p_weight_kg===12.5 && a.p_photos.length===1 && fixtures.__uploads[0].path.startsWith(`cargo/${L2}/erbil/`), JSON.stringify([r, a]))
  ok('cargo erbil arrival notifies the customer with kg and amount', n?.event_key?.startsWith(`cargo:${IT1}:erbil`) && n.kind==='cargo_erbil_arrived' && /12\.5 kg/.test(n.body) && /IQD/.test(n.body), JSON.stringify(n))
  ok('weighing alone does not claim all cartons arrived', n?.title==='وردەکاریی کاڵاکەت لە کۆگای هەولێر نوێ کرایەوە' && r.body.whatsapp_text.includes(n.title), JSON.stringify(n))
  ok('cargo erbil arrival WhatsApp text for Erbil staff carries no price', !/\$|IQD/.test(r.body.whatsapp_text) && /12\.5 kg/.test(r.body.whatsapp_text), r.body.whatsapp_text) }
reset(); fixtures.cargo_load_items[1].weight_kg = null; r = await multipart('warehouse_erbil', { action:'erbil_arrive', item_id:IT2 })
ok('cargo erbil arrival needs a weight or a photo', r.status===400 && !fixtures.__rpc.length, JSON.stringify(r))
reset(); r = await multipart('warehouse_erbil', { action:'erbil_arrive', item_id:IT2 })
ok('cargo erbil arrival of an already weighed line may add nothing but a confirmation', r.status===200, JSON.stringify(r))

// Weighing in one step: the price, the notice and what staff need to reach the customer.
const arrive = (role, fields, photos) => multipart(role, { action:'erbil_arrive', ...fields }, photos)
const notices = () => fixtures.__writes.filter(w => w.table==='customer_notifications').map(w => w.v)
for (const [name, fields] of [['weight', { item_id:IT1, weight_kg:0 }], ['CBM', { item_id:IT3, cbm:'0' }]]) {
  reset(); r = await arrive('warehouse_erbil', fields)
  ok(`cargo a ${name} of 0 is refused and nothing is recorded`, r.status===400 && !fixtures.__rpc.length && !notices().length, JSON.stringify(r))
}
{
  const own = [], price = (id) => ({ ...fixtures.cargo_load_items.find(i => i.id===id), ...lineWrites() }).rate_usd_per_kg
  for (const [who, id, want] of [['customer', IT1, 1.25], ['price list', IT2, 10]]) {
    reset(); fixtures.cargo_load_items.find(i => i.id===id).rate_usd_per_kg = null
    r = await arrive('admin', { item_id:id, weight_kg:4 })
    own.push([who, r.status, price(id), r.body.item?.amount_usd, want*4])
    ok(`cargo weighing a line without a price uses the ${who} price`, r.status===200 && price(id)===want && r.body.item.rate_usd_per_kg===want && r.body.item.amount_usd===want*4, JSON.stringify(own.at(-1)))
  }
  reset(); r = await arrive('admin', { item_id:IT1, weight_kg:4 })
  ok('cargo weighing never replaces a price that was already set', price(IT1)===1.5 && r.body.item.amount_usd===6, JSON.stringify(r.body.item))
  reset(); Object.assign(fixtures.cargo_load_items[1], { rate_usd_per_kg:null, item_type:'UNKNOWN TYPE' })
  r = await arrive('admin', { item_id:IT2, weight_kg:4 })
  ok('cargo weighing without any price still records the weight', r.status===200 && price(IT2)===null && r.body.item.weight_kg===4 && !r.body.item.rate_usd_per_kg, JSON.stringify(r))
  // A manager may give the price together with the weight: one save, one notice with the amount.
  reset(); Object.assign(fixtures.cargo_load_items[0], { rate_usd_per_kg:null, weight_kg:null, erbil_arrived_at:null })
  r = await arrive('admin', { item_id:IT1, weight_kg:4, rate_usd_per_kg:'2,5' })
  ok('cargo a price typed with the weight is in the first notice', r.status===200 && price(IT1)===2.5 && r.body.item.amount_usd===10
    && notices().length===1 && notices()[0].event_key===`cargo:${IT1}:erbil` && /10\$/.test(notices()[0].body), JSON.stringify([r.body, notices()]))
  reset(); fixtures.cargo_load_items[0].rate_usd_per_kg = null
  r = await arrive('admin', { item_id:IT1, weight_kg:10, rate_usd_per_kg:2 })
  ok('cargo a price typed after the weight tells the customer the amount', r.status===200 && notices().length===1
    && notices()[0].event_key.startsWith(`cargo:${IT1}:erbil:`) && /20\$/.test(notices()[0].body), JSON.stringify([r.body, notices()]))
  reset(); r = await arrive('admin', { item_id:IT1, weight_kg:10, rate_usd_per_kg:1.5 })
  ok('cargo the same weight and price sent again keep the first notice key', notices()[0]?.event_key===`cargo:${IT1}:erbil`, JSON.stringify(notices()))
  for (const [role, typed, want] of [['warehouse_erbil', 2, 403], ['warehouse', 2, 403], ['admin', 'abc', 400], ['admin', -1, 400]]) {
    reset(); fixtures.cargo_load_items[0].rate_usd_per_kg = null
    r = await arrive(role, { item_id:IT1, weight_kg:4, rate_usd_per_kg:typed }, [photo()])
    ok(`cargo ${role} typing the price "${typed}" while weighing gets ${want} and nothing is stored`, r.status===want && price(IT1)===null
      && !fixtures.__rpc.length && !fixtures.__uploads.length && !notices().length, JSON.stringify(r))
  }
  reset(); fixtures.cargo_load_items[0].rate_usd_per_kg = null; fixtures.cargo_loads[1].status = 'closed'
  r = await arrive('admin', { item_id:IT1, weight_kg:4 })
  ok('cargo a closed load takes neither weight nor price', r.status===409 && price(IT1)===null && !fixtures.__rpc.length && !fixtures.__uploads.length, JSON.stringify(r))
}
reset(); fixtures.cargo_load_items[0].weight_kg = null; r = await arrive('warehouse_erbil', { item_id:IT1, weight_kg:12 })
{ const n = notices()
  ok('cargo a weight entered after the photos still reaches the customer', n.length===1 && n[0].event_key.startsWith(`cargo:${IT1}:erbil:`) && /12 kg/.test(n[0].body) && /18\$/.test(n[0].body), JSON.stringify(n)) }
reset(); r = await arrive('warehouse_erbil', { item_id:IT1, weight_kg:12.5 }); const corrected = notices()[0]?.event_key
ok('cargo a corrected weight sends a new notice', corrected?.startsWith(`cargo:${IT1}:erbil:`), JSON.stringify(notices()))
reset(); r = await arrive('warehouse_erbil', { item_id:IT1, weight_kg:10 }, [photo()])
ok('cargo the same weight sent again keeps the first notice key', notices()[0]?.event_key===`cargo:${IT1}:erbil`, JSON.stringify(notices()))
reset(); fixtures.cargo_load_items[0].erbil_arrived_at = null; r = await arrive('warehouse_erbil', { item_id:IT1, weight_kg:12 })
ok('cargo the first arrival uses the first notice key', notices()[0]?.event_key===`cargo:${IT1}:erbil`, JSON.stringify(notices()))
ok('cargo weighing tells Erbil staff how to reach the customer, without prices', r.body.customer?.whatsapp_phone==='+9647500000000' && r.body.customer.has_account===true && !('amount_usd' in r.body.item) && !('rate_usd_per_kg' in r.body.item) && !/\$|IQD/.test(JSON.stringify(r.body)), JSON.stringify(r.body))
reset(); r = await arrive('warehouse_erbil', { item_id:IT2, weight_kg:3 })
ok('cargo weighing goods of an unregistered sender has no customer contact', r.status===200 && r.body.customer===null && r.body.notification.linked===false, JSON.stringify(r.body))

// Remove exactly the saved waybill the operator reviewed. Whole-line deletion,
// photo deletion and direct table writes are never part of this operation.
{
  const revision = '2026-12-28T10:15:16.987654+00:00'
  const data = { parcel_id:barcodeId, tracking_number:'TEST-001', item_id:IT1, load_id:L1, expected_updated_at:revision, adjust:'none' }
  const given = () => {
    reset()
    Object.assign(fixtures.cargo_load_items[0], {load_id:L1,updated_at:revision,erbil_arrived_at:null,delivered_at:null,pieces:0})
    Object.assign(fixtures.cargo_parcels[0], {id:barcodeId,load_id:L1,tracking_number:data.tracking_number})
    fixtures.__rpcResults.cargo_remove_tracking_v1 = a => ({removed_id:barcodeId,tracking_number:data.tracking_number,
      item_id:IT1,load_id:L1,boxes:a.p_adjust==='boxes'?2:3,pieces:0})
  }
  const remove = (role, changes={}) => post(role,{action:'remove_tracking',data:{...data,...changes}})
  given()
  r = await get('warehouse_uae','view=item&id='+IT1)
  ok('staff line includes a stable carrier parcel id',r.status===200 && r.body.parcels[0]?.id===barcodeId,JSON.stringify(r))
  for (const who of ['admin','super_admin','warehouse_uae','operations']) {
    given()
    r = await remove(who,{p_actor:L3,adjust:'boxes'})
    const call = fixtures.__rpc.find(x=>x.name==='cargo_remove_tracking_v1')?.args
    ok('single atomic tracking correction by '+who,r.status===200 && r.body.removed_id===barcodeId && r.body.boxes===2 &&
      call?.p_actor===who && call.p_item_id===IT1 && call.p_load_id===L1 && call.p_parcel_id===barcodeId &&
      call.p_expected_updated_at===revision && call.p_tracking===data.tracking_number && call.p_adjust==='boxes' &&
      !fixtures.__writes.length,JSON.stringify(r))
  }
  for (const [who,changes,status] of [
    ['warehouse_china',{},403],['warehouse_erbil',{},403],['driver',{},403],['accountant',{},403],
    ['admin',{load_id:L2},409],['admin',{expected_updated_at:'stale'},409],['admin',{adjust:'all'},400],
    ['admin',{tracking_number:'TEST 001'},400],['admin',{parcel_id:null},400],['admin',{item_id:null},400],
    ['admin',{expected_updated_at:null},400]
  ]) {
    given()
    r=await remove(who,changes)
    ok('no tracking change for '+who+' '+JSON.stringify(changes),r.status===status && !fixtures.__rpc.length && !fixtures.__writes.length,JSON.stringify(r))
  }
  for (const status of ['shipped','arrived','closed']) {
    given(); fixtures.cargo_loads[0].status=status
    r=await remove('admin')
    ok('no tracking removal after '+status,r.status===409 && r.body.code==='tracking_locked' && !fixtures.__rpc.length,JSON.stringify(r))
  }
  for (const code of ['tracking_locked','tracking_changed']) {
    given(); fixtures.__rpcError='cargo_'+code
    r=await remove('warehouse_uae')
    delete fixtures.__rpcError
    ok('tracking conflict is explicit '+code,r.status===409 && r.body.code===code,JSON.stringify(r))
  }
  given(); fixtures.__rpcResults.cargo_remove_tracking_v1=()=>({removed_id:L3})
  r=await remove('admin')
  ok('incorrect parcel receipt is never success',r.status>=500 && !r.body.ok,JSON.stringify(r))

  const next='JTE30000000001'
  const propose=(who,changes={})=>post(who,{action:'replace_tracking',data:{
    parcel_id:barcodeId,tracking_number:data.tracking_number,item_id:IT1,load_id:L1,
    expected_updated_at:revision,replacement:next,...changes}})
  const receipt={replaced_id:barcodeId,previous:data.tracking_number,tracking_number:next,
    item_id:IT1,load_id:L1,boxes:3,pieces:0}
  for(const who of ['admin','super_admin','warehouse_uae','operations']){
    given();fixtures.__rpcResults.cargo_replace_tracking_v1=()=>receipt
    r=await propose(who,{p_actor:L3,boxes:0,pieces:100})
    const call=fixtures.__rpc.find(x=>x.name==='cargo_replace_tracking_v1')?.args
    ok('replace one barcode without adjusting goods '+who,r.status===200&&r.body.replaced_id===barcodeId&&
      r.body.tracking_number===next&&call?.p_actor===who&&call.p_item_id===IT1&&call.p_load_id===L1&&
      call.p_parcel_id===barcodeId&&call.p_expected_updated_at===revision&&call.p_tracking===data.tracking_number&&
      call.p_replacement===next&&Object.keys(call).length===7&&fixtures.__rpc.length===1&&!fixtures.__writes.length,JSON.stringify(r))
  }
  for(const [who,changes,status] of [
    ['warehouse_china',{},403],['warehouse_erbil',{},403],['accountant',{},403],['driver',{},403],
    ['admin',{load_id:L2},409],['admin',{parcel_id:null},400],['admin',{expected_updated_at:'old'},409],
    ['admin',{adjust:'pieces'},400],...[data.tracking_number,null,12,'GC-102','GCN-DEADBEEF-C003','GC421',
      'GCBIN:1:DUBAI:A:END','M123456789012','C1234567890123','JTE 01','X'.repeat(61)].map(replacement=>['admin',{replacement},400])
  ]){
    given();r=await propose(who,changes)
    ok('unsafe replacement blocked '+who+' '+JSON.stringify(changes),r.status===status&&!fixtures.__rpc.length&&!fixtures.__writes.length,JSON.stringify(r))
  }
  given();r=await remove('warehouse_uae',{replacement:next})
  ok('ambiguous replacement cannot remove the parcel',r.status===400&&!fixtures.__rpc.length&&!fixtures.__writes.length)
  for(const code of ['tracking_locked','tracking_changed','tracking_taken']){
    given();fixtures.__rpcError='cargo_'+code
    r=await propose('warehouse_uae')
    delete fixtures.__rpcError
    ok('replacement conflict is explicit without leaking data '+code,r.status===409&&r.body.code===code&&!r.body.parcel,JSON.stringify(r))
  }
  for(const bad of [{previous:'OTHER'},{tracking_number:'OTHER'},{boxes:2},{pieces:1},{item_id:L2},{replaced_id:L3}]){
    given();fixtures.__rpcResults.cargo_replace_tracking_v1=()=>({...receipt,...bad})
    r=await propose('admin')
    ok('invalid replacement receipt rejected '+JSON.stringify(bad),r.status>=500&&!r.body.ok,JSON.stringify(r))
  }
}

// The optional origin weight corrects the total for exactly one revision.
// It must not price the line or overwrite a simultaneous carton receipt.
{
  const revision = '2026-12-28T11:24:38.057231+00:00'
  const given = () => {
    reset()
    Object.assign(fixtures.cargo_load_items[1], { load_id:L1, updated_at:revision, dubai_weight_kg:1.5, weight_kg:null, amount_usd:null })
  }
  const weigh = (role, changes={}) => post(role, { action:'update_item',
    data:{ id:IT2, dubai_weight_kg:'۱۲٫۷۵', expected_updated_at:revision, ...changes } })
  given()
  r = await weigh('warehouse_uae')
  ok('origin total replaces rather than adds and is not billed', r.status===200 && r.body.item.dubai_weight_kg===12.75 &&
    r.body.item.weight_kg===null && !('amount_usd' in r.body.item) && !fixtures.__rpc.length &&
    Object.keys(lineWrites()).sort().join()==='dubai_weight_kg,updated_by', JSON.stringify(r))
  for (const [who, data, status] of [
    ['warehouse_china',{},403], ['warehouse_erbil',{},403], ['driver',{},403],
    ['admin',{expected_updated_at:null},409], ['warehouse_uae',{expected_updated_at:revision.slice(0,23)+'Z'},409],
    ['admin',{weight_kg:42},400], ['admin',{payment_status:'paid'},400], ['admin',{boxes:2},400],
    ...[0,-1,100000,null,'','0.001','1e3','1,200','1.2.3',true,[1]].map(dubai_weight_kg=>['warehouse_uae',{dubai_weight_kg},400])
  ]) {
    given(); r = await weigh(who, data)
    ok('origin total refused for '+who+' '+JSON.stringify(data), r.status===status && !fixtures.__writes.length, JSON.stringify(r))
  }
  for (const status of ['shipped','arrived','closed']) {
    given(); fixtures.cargo_loads[0].status=status
    r = await weigh('admin')
    ok('no origin correction on a '+status+' load', r.status===409 && !fixtures.__writes.length)
  }
  given()
  fixtures.__waitRead = async table => {
    if (table==='cargo_loads') Object.assign(fixtures.cargo_load_items[1], { updated_at:'2026-12-28T11:24:39Z', boxes:2, dubai_weight_kg:18 })
  }
  try { r = await weigh('admin') } finally { delete fixtures.__waitRead }
  ok('the conditional write rejects an intervening receipt even after a successful read',r.status===409 &&
    fixtures.cargo_load_items[1].dubai_weight_kg===18 && !fixtures.__writes.some(w=>w.op==='insert'),JSON.stringify(r))
  const receipt = { action:'receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:1 }
  for (const [input,want,tracking=''] of [['',null],['٢,٧٥',2.75,'JTE987654321'],['۰٫۵',.5]]) {
    reset(); r = await multipart('warehouse_uae', { ...receipt, dubai_weight_kg:input, tracking_number:tracking })
    ok('origin intake accepts optional or local digits '+input,r.status===200 &&
      fixtures.__rpc.find(x=>x.name===(tracking?'cargo_receive_reviewed_v1':'cargo_receive_line_v2'))?.args.p_dubai_weight_kg===want,JSON.stringify(r))
  }
  reset(); r = await multipart('warehouse_uae', { ...receipt, dubai_weight_kg:'0.003' }, [photo()])
  ok('intake rejects invalid kg before uploads, rounding or writing',r.status===400 && !fixtures.__uploads.length && !fixtures.__rpc.length)
}

// line edits: field-level permissions
for (const [who, body, want] of [
  ['warehouse_erbil', { rate_usd_per_kg:2 }, 403], ['accountant', { rate_usd_per_kg:2 }, 200], ['finance', { rate_usd_per_kg:2 }, 403],
  ['warehouse_uae', { weight_kg:11 }, 403], ['warehouse_erbil', { weight_kg:11 }, 200],
  ['finance', { payment_status:'paid' }, 200], ['driver', { payment_status:'paid' }, 403], ['finance', { payment_status:'free' }, 400],
  ['driver', { delivery_driver:'REBIN KIA' }, 200], ['driver', { delivered:true }, 403], ['accountant', { delivered:true }, 200], ['warehouse_uae', { delivered:true }, 403],
  ['warehouse_uae', { boxes:4 }, 409], ['delivery', { boxes:4 }, 403], ['warehouse_uae', { boxes:-1 }, 400],
]) { reset(); r = await post(who, { action:'update_item', data:{ id:IT1, ...body } }); ok(`cargo line edit ${JSON.stringify(body)} by ${who} -> ${want}`, r.status===want, JSON.stringify(r)) }
for (const kind of ['manual','sticker','carrier']) {
  reset()
  const line=fixtures.cargo_load_items[1]
  line.updated_at='2026-12-30T12:00:00Z'
  line.load_id=L1
  if(kind!=='manual')fixtures.cargo_parcels.push({...fixtures.cargo_parcels[0],kind,item_id:IT2,load_id:L1})
  r=await post('warehouse_uae',{action:'update_item',data:{id:IT2,boxes:4,pieces:2}})
  ok('Dubai legacy quantity editor '+kind,kind==='carrier'
    ? r.status===409 && r.body.code==='split_changed' && !('boxes' in lineWrites())
    : r.status===200 && lineWrites().boxes===4 && lineWrites().pieces===2,JSON.stringify(r))
}
reset(); r = await post('accountant', { action:'update_item', data:{ id:IT1, rate_usd_per_kg:2 } })
ok('cargo line edit returns the money fields to accountants', r.body.item?.rate_usd_per_kg===2, JSON.stringify(r.body))
reset(); fixtures.cargo_loads[1].status = 'closed'; r = await post('accountant', { action:'update_item', data:{ id:IT1, weight_kg:9 } })
ok('cargo lines of a closed load cannot change weight', r.status===409, JSON.stringify(r))
reset(); fixtures.cargo_loads[1].status = 'closed'; r = await post('finance', { action:'update_item', data:{ id:IT1, payment_status:'paid' } })
ok('cargo payment can still be recorded on a closed load', r.status===200, JSON.stringify(r))
reset(); r = await post('driver', { action:'mark_delivered', data:{ item_ids:[IT1], delivery_driver:'HIPER' } })
ok('cargo drivers cannot mark goods delivered without a photo', r.status===403 && !fixtures.__writes.some(w => w.table==='cargo_load_items'), JSON.stringify(r))
reset(); r = await post('accountant', { action:'mark_delivered', data:{ item_ids:[IT1, IT2], delivery_driver:'HIPER' } })
ok('cargo delivery of goods not yet in Erbil is refused', r.status===409, JSON.stringify(r))
reset(); r = await post('accountant', { action:'mark_delivered', data:{ item_ids:[IT1], delivery_driver:'HIPER' } })
ok('cargo manager correction marks the line, its cartons and notifies the customer', r.status===200 && r.body.delivered===1 && fixtures.__writes.some(w => w.table==='customer_notifications' && w.v.event_key===`cargo:${IT1}:delivered`)
  && fixtures.__writes.some(w => w.table==='cargo_parcels' && w.op==='update' && w.v.delivered_by==='accountant'), JSON.stringify([r, fixtures.__writes]))
reset(); r = await post('warehouse_uae', { action:'delete_item', data:{ id:IT1 } })
ok('cargo lines of an arrived load cannot be removed by Dubai staff', r.status===403, JSON.stringify(r))
reset(); r = await post('admin', { action:'delete_item', data:{ id:IT1 } })
ok('cargo line removal by a manager also removes its photos', r.status===200 && fixtures.__removed.length===2 && fixtures.__writes.some(w => w.table==='cargo_load_items' && w.op==='delete'), JSON.stringify([r, fixtures.__removed]))

// No client can send a previously opened loading pass or supply a different operator.
{
  const warehouse='warehouse_uae', code='JTE30000000014'
  for(const pass of [undefined,0,2,'1']) {
    reset();r=await post(warehouse,{action:'set_load_status',data:{id:L1,status:'shipped',pass}})
    ok('wrong or absent pass stopped '+pass,r.status===409&&!fixtures.__writes.some(x=>x.table==='cargo_loads'),JSON.stringify(r))
  }
  reset()
  fixtures.__rpcResults.gc_loading_board_v1=()=>({pass:1,tab:'missing',rows:[],ready:false})
  r=await get(warehouse,'view=loading&id='+L1)
  ok('branch loading overview',r.status===200 && !r.body.board.ready,JSON.stringify(r))
  const scan={action:'check_loading',data:{load_id:L1,tracking:code,pass:1,p_actor:L3}}
  fixtures.__rpcResults.gc_check_loading_v1=()=>({result:'loaded',mark:L2,code,pass:1,checked:1})
  r=await post(warehouse,scan)
  ok('operator from signed session',r.status===200&&r.body.scan.checked===1&&fixtures.__rpc.at(-1).args.p_actor!==L3&&fixtures.__rpc.at(-1).args.p_actor,JSON.stringify(r))
  r=await post('warehouse_erbil',scan)
  ok('Erbil may not load at origin',r.status===403,JSON.stringify(r))
  r=await post('driver',scan)
  ok('driver cannot check loading',r.status===403,JSON.stringify(r))
  r=await post(warehouse,{...scan,action:'undo_loading'})
  ok('unload requires the exact mark',r.status===400,JSON.stringify(r))
  const batch={action:'check_loading_batch',data:{load_id:L1,codes:[code,'JTE98765432100'],pass:1,p_actor:L3}}
  fixtures.__rpcResults.gc_check_loading_batch_v1=a=>a.p_codes.map((s,i)=>({code:s,scan:i?{result:'other',gc:'private'}:{code:s,result:'loaded',pass:1,checked:2,mark:L2}}))
  r=await post(warehouse,batch)
  ok('ordered batch verifies staff identity and strips mismatched customer detail',r.status===200&&r.body.results[1].scan.result==='other'&&!r.body.results[1].scan.gc&&fixtures.__rpc.at(-1).args.p_actor!==L3)
  for(const codes of [[code,code],[code],Array(17).fill(code),[code,null]]){
    r=await post(warehouse,{...batch,data:{...batch.data,codes}})
    ok('malformed queue rejected',r.status===400)
  }
  r=await post('driver',batch);ok('non-warehouse cannot submit queued loading scans',r.status===403)
  fixtures.__rpcResults.gc_check_loading_v1=()=>({result:'other',gc:'do not return',tracking:'private'})
  r=await post(warehouse,scan)
  ok('other load does not identify the other customer',r.status===200&&r.body.scan.result==='other'&&!r.body.scan.gc&&!r.body.scan.tracking,JSON.stringify(r))
  fixtures.__rpcResults.gc_check_loading_v1=()=>({result:'loaded',mark:L2,code:'XXX',pass:1,checked:1})
  r=await post(warehouse,scan)
  ok('wrong barcode in response is never a success',r.status>=400,JSON.stringify(r))
}
// A manager can send an unfinished load, but only with a written reason and through the locked database action.
{
  const send=(who,data)=>post(who,{action:'set_load_status',data:{id:L1,status:'shipped',pass:1,...data}})
  const asked=()=>(fixtures.__rpc||[]).filter(x=>x.name==='gc_dispatch_with_reason_v1')
  const direct=()=>fixtures.__writes.some(x=>x.table==='cargo_loads')
  const reply=()=>{fixtures.__rpcResults.gc_dispatch_with_reason_v1=()=>({...fixtures.cargo_loads.find(l=>l.id===L1),status:'shipped',shipped_at:'2026-12-24T19:30:00Z'})}
  for(const who of ['admin','super_admin']) {
    reset();reply();r=await send(who,{reason:'  The truck already left  ',p_actor:L3})
    ok(who+' sends with a reason',r.status===200&&r.body.load.status==='shipped'&&asked().length===1&&!direct(),JSON.stringify(r))
    const a=asked()[0]?.args||{}
    ok(who+' reason carries the load, the pass and the signed-in manager',a.p_load===L1&&a.p_pass===1&&a.p_reason==='The truck already left'&&a.p_actor&&a.p_actor!==L3,JSON.stringify(a))
    ok(who+' reason is written to the activity log',fixtures.__writes.some(w=>w.table==='staff_activity_log'&&JSON.stringify(w.v).includes('The truck already left')),JSON.stringify(fixtures.__writes))
  }
  for(const who of ['warehouse_uae','accountant','warehouse_erbil','ops-dubai']) {
    reset();reply();r=await send(who,{reason:'The truck already left'})
    ok(who+' cannot use a reason',r.status===403&&!asked().length&&!direct(),JSON.stringify(r))
  }
  for(const reason of ['','  no ','x'.repeat(501),42,null]) {
    reset();reply();r=await send('admin',{reason})
    ok('reason is checked: '+String(reason).slice(0,6),r.status===400&&r.body.code==='reason_required'&&!asked().length&&!direct(),JSON.stringify(r))
  }
  for(const pass of [undefined,2,'1']) {
    reset();reply();r=await send('admin',{reason:'The truck already left',pass})
    ok('a reason does not excuse a stale page '+pass,r.status===409&&!asked().length,JSON.stringify(r))
  }
  reset();fixtures.__rpcErrors={gc_dispatch_with_reason_v1:{code:'P0001',message:'gc_loading_changed'}}
  r=await send('admin',{reason:'The truck already left'});delete fixtures.__rpcErrors
  ok('two managers at once: the second is told that the load changed',r.status===409&&r.body.code==='loading_changed',JSON.stringify(r))
}
// Customers with goods in a load are told once when it leaves the warehouse where it was filled.
{
  const C2='99999999-9999-4999-8999-999999999991', C3='99999999-9999-4999-8999-999999999992'
  const fill=()=>{
    reset()
    const goods=(id,customer,label)=>({id,load_id:L1,directory_customer_id:customer,gc_code:customer?'GC-1':null,customer_label:label,customer_key:customer||label,item_type:'SHEIN',boxes:1,pieces:0})
    fixtures.cargo_load_items.push(goods('a1',C1,'Ahmad'),goods('a2',C1,'Ahmad'),goods('a3',C2,'No account'),goods('a4',C3,'Left us'),goods('a5',null,'Walk-in'))
    fixtures.customer_directory.push({id:C2,gc_code:'GC-1002',code:'GC-1002',auth_user_id:null,is_active:true},{id:C3,gc_code:'GC-1003',code:'GC-1003',auth_user_id:'cust-user-3',is_active:false})
  }
  const told=()=>fixtures.__writes.filter(w=>w.table==='customer_notifications')
  const rows=()=>told().flatMap(w=>w.v)
  const leave=(who,data)=>post(who,{action:'set_load_status',data:{id:L1,status:'shipped',pass:1,...data}})
  fill();r=await leave('warehouse_uae')
  ok('departure tells each customer with an account once, however many lines they have',r.status===200&&told().length===1&&told()[0].op==='upsert'&&rows().length===1&&rows()[0].customer_user_id==='cust-user-1',JSON.stringify([r,told()]))
  ok('departure notice names the load and the city it left',rows()[0]?.kind==='cargo_shipped'&&rows()[0].title==='بارەکەت لە دوبەی بەڕێکەوت'&&rows()[0].body==='بار \u206654\u2069',JSON.stringify(rows()))
  ok('departure notice opens the page of that load',rows()[0]?.action_url===`/#load/${L1}`,JSON.stringify(rows()))
  ok('departure notice belongs to the load, so sending it again stays quiet',rows()[0]?.event_key===`cargo-load:${L1}:shipped`,JSON.stringify(rows()))
  ok('staff see how many customers were told',r.body?.notified===1,JSON.stringify(r))
  fill();fixtures.__rpcResults.gc_dispatch_with_reason_v1=()=>({...fixtures.cargo_loads.find(l=>l.id===L1),status:'shipped',shipped_at:'2026-12-24T19:30:00Z'})
  r=await leave('admin',{reason:'The truck already left'})
  ok('a departure with a reason tells them too',r.status===200&&rows().length===1&&r.body.notified===1&&!JSON.stringify(rows()).includes('truck'),JSON.stringify([r,told()]))
  fill();fixtures.__dbError='customer_notifications';r=await leave('warehouse_uae');delete fixtures.__dbError
  ok('a notice that cannot be saved never stops a departure',r.status===200&&r.body.load?.status==='shipped'&&r.body.notified===0,JSON.stringify(r))
  fill();fixtures.__dbError='cargo_load_items';r=await leave('warehouse_uae');delete fixtures.__dbError
  ok('goods that cannot be read never stop a departure',r.status===200&&r.body.notified===0&&!told().length,JSON.stringify(r))
  fill();fixtures.cargo_loads[0].status='shipped';r=await post('admin',{action:'set_load_status',data:{id:L1,status:'arrived'}})
  ok('arrival of the load itself sends no departure notice',r.status===200&&!told().length&&!('notified' in r.body),JSON.stringify(r))
  fill();fixtures.cargo_loads[0].status='shipped';fixtures.__eqs=[];r=await post('admin',{action:'set_load_status',data:{id:L1,status:'receiving'}})
  ok('taking a departure back takes only its own notice back',r.status===200&&told().length===1&&told()[0].op==='delete'
    &&fixtures.__eqs.filter(x=>x.table==='customer_notifications').map(x=>x.col+'='+x.val).join()===`event_key=cargo-load:${L1}:shipped`,JSON.stringify([r,told()]))
  fill();fixtures.cargo_loads[0].status='shipped';fixtures.__dbError='customer_notifications';r=await post('admin',{action:'set_load_status',data:{id:L1,status:'receiving'}});delete fixtures.__dbError
  ok('a notice that cannot be taken back never keeps the load closed',r.status===200&&r.body.load?.status==='receiving',JSON.stringify(r))
  fill();r=await leave('warehouse_uae',{pass:2})
  ok('a refused departure tells nobody',r.status===409&&!told().length,JSON.stringify(r))
  reset();r=await post('wh-china',{action:'set_load_status',data:{id:L4,status:'shipped',pass:1}})
  ok('a load from China says China',r.status===200&&rows()[0]?.title==='بارەکەت لە چین بەڕێکەوت',JSON.stringify([r,told()]))
}
// loads
// A phone can lose its connection after a successful save. One form
// identifies one load, including across two concurrent requests.
{
  const client_load_id = '2ed8230a-9679-48f4-a8cd-3157a71f483e'
  const data = { client_load_id, origin:'dubai', mode:'land', load_code:'55', notes:'Dock', fx_iqd_per_usd:1499.5 }
  const create = (patch = {}, who = 'accountant') => post(who, { action:'create_load', data:{ ...data, ...patch } })
  const inserted = () => fixtures.__writes.filter(w => w.table==='cargo_loads' && w.op==='insert')
  reset()
  r = await create()
  ok('the price manager can set a verified rate on the first load', r.status===200 && r.body.load?.id===client_load_id &&
    r.body.load.fx_iqd_per_usd===1499.5 && inserted().length===1, JSON.stringify(r))
  const saved = { ...inserted()[0].v }
  fixtures.cargo_loads.push(saved)
  const writes = fixtures.__writes.length
  r = await create()
  ok('same load form after loss of reply returns the saved load without a second audit or write',
    r.status===200 && r.body.already && r.body.load?.id===client_load_id && fixtures.__writes.length===writes)
  for (const patch of [{load_code:'56'},{origin:'china',mode:'air'},{notes:'Changed'},{fx_iqd_per_usd:1500}]) {
    r = await create(patch)
    ok('a reused load request cannot silently change '+Object.keys(patch)[0],
      r.status===409 && r.body.code==='load_request_changed' && !r.body.load && fixtures.__writes.length===writes)
  }
  reset()
  fixtures.cargo_loads.push({...saved,created_by:'different-operator'})
  r = await create()
  ok('another operator cannot claim the retry', r.status===409 && !r.body.load && !inserted().length)
  reset()
  fixtures.__insertErrors = { cargo_loads:{ shift(){ fixtures.cargo_loads.push(saved); return {code:'23505'} } } }
  r = await create()
  ok('simultaneous creation returns the matching receipt once', r.status===200 && r.body.already &&
    r.body.load?.id===client_load_id && !fixtures.__writes.some(w=>w.table==='staff_activity_log'), JSON.stringify(r))
  reset()
  fixtures.__insertErrors = { cargo_loads:[{code:'23505'}] }
  r = await create({load_code:'54'})
  ok('number taken by an unrelated load is a conflict, not a replay', r.status===409 && r.body.code==='load_exists' && !r.body.already)
  delete fixtures.__insertErrors
  reset()
  for (const invalid of [{fx_iqd_per_usd:0},{fx_iqd_per_usd:99999.999},{client_load_id:'bad-id'},{load_code:''}]) {
    r = await create(invalid)
    ok('a form with invalid '+Object.keys(invalid)[0]+' is not saved', r.status===400 && !inserted().length)
  }
  const inherit = expected => post('admin', { action:'create_load', data:{ client_load_id, load_code:'55', expected_fx_iqd_per_usd:expected } })
  r = await inherit(1500)
  ok('an inherited rate that has changed needs review', r.status===409 && r.body.code==='load_fx_changed' && !inserted().length, JSON.stringify(r))
  r = await inherit(1680)
  ok('the displayed current rate is accepted', r.status===200 && inserted()[0].v.fx_iqd_per_usd===1680)
  reset()
  Object.assign(fixtures.exchange_rates[0],{rate:1687.5,usd_to_iqd:1687.5})
  r = await inherit(1680)
  ok('stale first page cannot create at the last load rate',r.status===409 && r.body.code==='load_fx_changed' && !inserted().length)
  r = await inherit(1687.5)
  ok('new work uses 1687.50 and keeps the old load at 1680',r.status===200 && inserted()[0].v.fx_iqd_per_usd===1687.5 && fixtures.cargo_loads[0].fx_iqd_per_usd===1680)
  reset()
  Object.assign(fixtures.exchange_rates[0],{rate:1687.5,usd_to_iqd:1687.5})
  r = await post('warehouse_uae', { action:'create_load', data:{load_code:'55',fx_iqd_per_usd:1490} })
  ok('warehouse uses the current rate without setting or seeing it',r.status===200 && inserted()[0].v.fx_iqd_per_usd===1687.5 && !('fx_iqd_per_usd' in r.body.load))
  for(const corrupt of [[],[...fixtures.exchange_rates,...fixtures.exchange_rates],[{...fixtures.exchange_rates[0],rate:1505}]]){
    reset()
    fixtures.exchange_rates=corrupt
    r=await post('warehouse_uae',{action:'create_load',data:{load_code:'55'}})
    ok('unavailable, duplicate or conflicting FX keeps the load unsaved',r.status===409 && !inserted().length,JSON.stringify(r))
  }
  reset()
  fixtures.__dbError='exchange_rates'
  r = await post('warehouse_uae', { action:'create_load', data:{load_code:'55'} })
  ok('a failed rate lookup cannot quietly default the new load', r.status===500 && !inserted().length)
  delete fixtures.__dbError
  reset()
}
{
  for (const [codes, expected] of [[['28-12-2026'],'1'],[['48-52','28-12-2026'],'53'],[['54','2026/12/29','DXB-LAND-2026-60'],'55']]) {
    reset()
    fixtures.cargo_loads = codes.map((load_code,i)=>({...fixtures.cargo_loads[i],load_code}))
    const opened=await post('warehouse_uae',{action:'create_load',data:{}})
    ok('cargo dates and custom names do not advance the load counter '+expected,opened.status===200 && fixtures.__writes.find(w=>w.table==='cargo_loads')?.v.load_code===expected, JSON.stringify(opened.body))
  }
  reset()
  // Customers are quoted from the public price list.
  const list=fixtures.pricing_rates
  fixtures.pricing_rates=[{origin_key:'usa',transport_mode:'air',destination_key:'erbil',is_active:true},
    {origin_key:'china',transport_mode:'sea',destination_key:'erbil',is_active:false},
    // Older rows as the quote accepts them.
    {origin_key:'China',transport_mode:'Air',destination_key:'Erbil',is_active:true},
    {origin_key:'UAE',transport_mode:'land',destination_key:'ERBIL',is_active:true},
    // One price has ended, one starts later and one is for today only.
    {origin_key:'dubai',transport_mode:'air',destination_key:'erbil',is_active:true,effective_from:'2026-01-01',effective_to:'2026-10-01'},
    {origin_key:'dubai',transport_mode:'air',destination_key:'erbil',is_active:true,effective_from:'2999-01-01',effective_to:null},
    {origin_key:'dubai',transport_mode:'sea',destination_key:'erbil',is_active:true,...Object.fromEntries(['effective_from','effective_to'].map(k=>[k,new Date().toISOString().slice(0,10)]))}]
  fixtures.__ilikes=[]
  fixtures.cargo_rate_card.push({origin:'usa',mode:'air',item_type:'OLD',is_active:false})
  const report=await get('accountant','view=rate_coverage')
  const usa=report.body.routes?.find(x=>x.origin==='usa')
  ok('cargo readiness separates estimates from active tariffs',report.status===200 && report.body.routes?.length===6 && usa?.types===0 && usa?.estimates===1 && report.body.routes.find(x=>x.origin==='china' && x.mode==='sea').estimates===0 && report.body.routes.find(x=>x.mode==='land').types===2,JSON.stringify(report.body))
  const estimates=(origin,mode)=>report.body.routes?.find(x=>x.origin===origin && x.mode===mode)?.estimates
  ok('older spellings of a route count as the same route',estimates('china','air')===1 && estimates('dubai','land')===1 &&
    fixtures.__ilikes.some(x=>x.table==='pricing_rates' && x.col==='destination_key' && x.val==='erbil'),JSON.stringify(report.body))
  ok('only a price in force today counts as an estimate',estimates('dubai','air')===0 && estimates('dubai','sea')===1,JSON.stringify(report.body))
  const local=await get('warehouse_uae','view=rate_coverage')
  ok('cargo readiness for a yard contains only type counts on assigned routes',local.body.routes?.length===3 && local.body.routes.every(x=>x.origin==='dubai' && Object.keys(x).sort().join(',')==='mode,origin,types'),JSON.stringify(local.body))
  ok('drivers do not receive price coverage', (await get('driver','view=rate_coverage')).status===403)
  fixtures.__dbError='cargo_rate_card'
  const failed=await get('admin','view=rate_coverage')
  ok('read failure is not a list of missing prices',failed.status>=500 && failed.body.routes===undefined,JSON.stringify(failed.body))
  delete fixtures.__dbError
  fixtures.pricing_rates=list
}
reset(); r = await post('warehouse_uae', { action:'create_load', data:{} })
{ const w = fixtures.__writes.find(x => x.table==='cargo_loads' && x.op==='insert')?.v
  ok('cargo new load gets the next number and the carrier prices of the price list', r.status===200 && w?.load_code==='55' && w.carrier_rates.SHEIN===1.25 && w.carrier_rates.IHERB===8 && w.fx_iqd_per_usd===1680, JSON.stringify([r, w])) }
reset(); r = await post('warehouse_uae', { action:'create_load', data:{ fx_iqd_per_usd:1500 } })
ok('cargo exchange rate on a new load can only be set by price managers', fixtures.__writes.find(x => x.table==='cargo_loads' && x.op==='insert')?.v.fx_iqd_per_usd===1680, JSON.stringify(fixtures.__writes))
for (const [who, want] of [['driver',403],['warehouse_erbil',403],['finance',403],['accountant',200],['ops-dubai',200]]) { reset(); r = await post(who, { action:'create_load', data:{ load_code:'60' } }); ok(`cargo open load by ${who} -> ${want}`, r.status===want, JSON.stringify(r)) }
reset(); r = await post('warehouse_uae', { action:'create_load', data:{ load_code:'-x' } }); ok('cargo load number is validated', r.status===400, JSON.stringify(r))
for (const [who, id, to, want] of [
  ['warehouse_uae', L1, 'shipped', 200], ['warehouse_erbil', L1, 'shipped', 403], ['warehouse_uae', L1, 'closed', 409],
  ['warehouse_uae', L2, 'closed', 403], ['accountant', L2, 'closed', 200], ['warehouse_erbil', L2, 'shipped', 403],
  ['admin', L3, 'arrived', 200], ['warehouse_uae', L3, 'arrived', 403],
]) { reset(); if (id===L1 && to==='shipped' && who==='warehouse_erbil') fixtures.cargo_loads[0].status='receiving'; r = await post(who, { action:'set_load_status', data:{ id, status:to,pass:1 } }); ok(`cargo load ${to} by ${who} -> ${want}`, r.status===want, JSON.stringify(r)) }
reset(); r = await post('accountant', { action:'set_load_status', data:{ id:L2, status:'closed' } })
ok('cargo closing a load stamps closed_at', fixtures.__writes.find(x => x.table==='cargo_loads' && x.op==='update')?.v.closed_at, JSON.stringify(fixtures.__writes))
reset(); r = await post('warehouse_uae', { action:'update_load', data:{ id:L1, fx_iqd_per_usd:1500 } }); ok('cargo exchange rate change by Dubai staff is refused', r.status===403, JSON.stringify(r))
reset(); r = await post('accountant', { action:'update_load', data:{ id:L1, fx_iqd_per_usd:1500, carrier_rates:{ shine:'1.3' } } })
ok('cargo carrier prices are saved under the cleaned type', r.status===200 && fixtures.__writes.find(x => x.table==='cargo_loads' && x.op==='update')?.v.carrier_rates.SHEIN===1.3, JSON.stringify(fixtures.__writes))
{
  const updateFx = expected => post('accountant',{action:'update_load',data:{
    id:L1, fx_iqd_per_usd:'1688.25',expected_fx_iqd_per_usd:expected,notes:'Use the agreed rate'
  }})
  reset(); r = await updateFx(1680)
  ok('load price edits compare against the saved rate, not against TNFX',r.status===200 &&
    r.body.load.fx_iqd_per_usd===1688.25 && !fixtures.__writes.some(w=>w.table==='exchange_rates' || 'expected_fx_iqd_per_usd' in w.v))
  for(const stale of [null,'abc',1687.5,168000]) {
    reset(); r = await updateFx(stale)
    ok('stale or malformed original FX is refused with all edits: '+stale,r.status===409 && !fixtures.__writes.length)
  }
  for (const change of [{status:'closed'},{fx_iqd_per_usd:1675}]) {
    reset()
    fixtures.__waitRead=async table=>{
      if(table==='cargo_loads') fixtures.cargo_loads[0]={...fixtures.cargo_loads[0],...change}
    }
    try { r=await updateFx(1680) } finally { delete fixtures.__waitRead }
    ok('conditional FX edit refuses concurrent '+Object.keys(change)[0],r.status===409 && !fixtures.__writes.some(w=>w.op==='insert'),JSON.stringify(r))
  }
}
reset(); r = await post('accountant', { action:'update_load', data:{ id:L1, notes:'Check the cartons' } })
{
  const updated = fixtures.__writes.find(w => w.table==='cargo_loads' && w.op==='update')?.v
  ok('a note-only change acknowledges the correct load and writes no price, FX or carrier fields',
    r.status===200 && r.body.ok===true && r.body.load?.id===L1 && updated?.notes==='Check the cartons' &&
    Object.keys(updated).every(key=>key==='notes'||key==='updated_by'), JSON.stringify({r,updated}))
}
reset(); r = await post('accountant', { action:'update_load', data:{ id:L1, final_cost_usd:'0' } })
ok('a zero final carrier cost stays distinct from an unknown cost',
  r.status===200 && r.body.load?.id===L1 && fixtures.__writes.find(w=>w.table==='cargo_loads'&&w.op==='update')?.v.final_cost_usd===0, JSON.stringify(r))

// prices
for (const [who, want] of [['operations',403],['finance',403],['warehouse_uae',403],['accountant',200],['super_admin',200]]) { reset(); r = await post(who, { action:'save_rate', data:{ item_type:'C.O.S', sell_usd_per_kg:4, carrier_usd_per_kg:3 } }); ok(`cargo price list save by ${who} -> ${want}`, r.status===want, JSON.stringify(r)) }
reset(); r = await post('accountant', { action:'save_customer_rate', data:{ gc_code:'GC-1001', item_type:'SHEIN', sell_usd_per_kg:1.2 } })
ok('cargo customer price is saved for the customer', r.status===200 && fixtures.__writes.some(w => w.table==='cargo_customer_rates' && w.op==='upsert' && w.v.directory_customer_id===C1 && w.v.sell_usd_per_kg===1.2), JSON.stringify(fixtures.__writes))
{
  const price={origin:'dubai',mode:'land',item_type:'SHEIN',gc_code:'GC-1001',sell_usd_per_kg:1.5,carrier_usd_per_kg:1.25}
  for (const [action,key] of [['save_rate','carrier_usd_per_kg'],['save_rate','sell_usd_per_kg'],['save_customer_rate','sell_usd_per_kg']]) {
    for (const invalid of [undefined, null, '', '  ', '-0.01', '0.001', '1e3', '1,000', 10000, '9٩٩۹٫۹۹۰', false, []]) {
      reset(); r=await post('accountant',{action,data:{...price,[key]:invalid}})
      ok('invalid '+action+' '+key+' rejected before writing '+JSON.stringify(invalid),r.status===400 && !fixtures.__writes.some(w=>['cargo_customer_rates','cargo_rate_card'].includes(w.table)),JSON.stringify(r))
    }
  }
  reset(); r=await post('accountant',{action:'save_rate',data:{...price,sell_usd_per_kg:'٢٫۷۵',carrier_usd_per_kg:'0'}})
  ok('an explicit zero carrier cost is valid',r.status===200 && fixtures.__writes.some(w=>w.table==='cargo_rate_card'&&w.v.sell_usd_per_kg===2.75&&w.v.carrier_usd_per_kg===0),JSON.stringify(r))
  reset(); r=await post('accountant',{action:'save_customer_rate',data:{...price,sell_usd_per_kg:'۰,۰۰'}})
  ok('a deliberately free customer rate is saved, never deleted',r.status===200 && fixtures.__writes.some(w=>w.table==='cargo_customer_rates'&&w.op==='upsert'&&w.v.sell_usd_per_kg===0),JSON.stringify(r))
  reset(); fixtures.__insertErrors={cargo_rate_card:[{code:'23505'}]}
  r=await post('accountant',{action:'save_rate',data:{...price,item_type:'SHINE',create_only:true}})
  ok('adding an alias cannot replace an existing rate',r.status===409&&!fixtures.__writes.some(w=>w.table==='cargo_rate_card'&&w.op==='upsert'),JSON.stringify(r))
  reset(); r=await post('accountant',{action:'save_rate',data:{...price,item_type:'FRUIT',create_only:true}})
  ok('new type uses an insert',r.status===200&&fixtures.__writes.some(w=>w.table==='cargo_rate_card'&&w.op==='insert'&&w.v.item_type==='FRUIT'),JSON.stringify(r))
  for(const [action,expect,status] of [
    ['save_rate',{expected_price:1.5,expected_cost:1.25},200],
    ['save_rate',{expected_price:1.5,expected_cost:1.24},409],
    ['save_rate',{expected_price:1.4,expected_cost:1.25},409],
    ['save_rate',{expected_price:1.5},400],
    ['save_customer_rate',{expected_price:1.25},200],
    ['save_customer_rate',{expected_price:1.24},409],
    ['save_customer_rate',{expected_price:null},409],
  ]) {
    reset()
    if(expect.expected_price===null) fixtures.__insertErrors={cargo_customer_rates:[{code:'23505'}]}
    r=await post('accountant',{action,data:{...price,sell_usd_per_kg:1.78,...expect}})
    ok('rate write checks '+action+' '+JSON.stringify(expect),r.status===status&&!fixtures.__writes.some(w=>w.op==='upsert'),JSON.stringify(r))
  }
  const remove={directory_customer_id:C1,origin:'dubai',mode:'land',item_type:'SHEIN',expected_price:1.25}
  for (const [who,override,status] of [['warehouse_uae',{},403],['accountant',{origin:''},400],['accountant',{mode:''},400],
    ['accountant',{expected_price:null},400],['accountant',{directory_customer_id:''},400],['accountant',{item_type:''},400],
    ['accountant',{expected_price:0},409],['accountant',{origin:'china',mode:'sea'},409],['accountant',{item_type:'SHINE'},409],['accountant',{},200]]) {
    reset(); fixtures.__eqs=[]
    r=await post(who,{action:'remove_customer_rate',data:{...remove,...override}})
    const removed=fixtures.__writes.some(w=>w.table==='cargo_customer_rates'&&w.op==='delete')
    ok('explicit customer rate removal '+JSON.stringify(override)+' by '+who+' -> '+status,r.status===status && removed===(status===200||status===409),JSON.stringify(r))
    if(status===200) {
      const conditions=fixtures.__eqs.filter(w=>w.table==='cargo_customer_rates')
      ok('delete matches the displayed customer, goods, route and amount',Object.entries({...price,directory_customer_id:C1,sell_usd_per_kg:1.25})
        .filter(([k])=>k!=='gc_code'&&k!=='carrier_usd_per_kg').every(([k,v])=>conditions.some(w=>w.col===k&&w.val===v)),JSON.stringify(conditions))
    }
  }
}
reset(); fixtures.cargo_load_items[1].rate_usd_per_kg = null; r = await post('accountant', { action:'apply_rates', data:{ id:L2 } })
ok('cargo apply prices fills only lines without a price', r.status===200 && r.body.updated===1, JSON.stringify(r))

// routes: Dubai land/air/sea, China air/sea, USA air
reset()
r = await get('super_admin', 'view=loads'); ok('cargo caps list every origin and the expanded Dubai route for managers', JSON.stringify(r.body.can.origins)==='["dubai","china","usa"]' && r.body.routes.dubai.join()==='land,air,sea' && r.body.routes.china.join()==='air,sea' && r.body.routes.usa.join()==='air', JSON.stringify(r.body))
r = await get('wh-china', 'view=loads'); ok('cargo China warehouse receives only in China', JSON.stringify(r.body.can.origins)==='["china"]' && r.body.can.dubai===false && r.body.can.erbil===false, JSON.stringify(r.body.can))
r = await get('ops-dubai', 'view=loads'); ok('cargo Dubai operations receive only in Dubai', JSON.stringify(r.body.can.origins)==='["dubai"]', JSON.stringify(r.body.can))
r = await get('wh-erbil', 'view=loads'); ok('cargo Erbil warehouse receives nowhere', r.body.can.origins.length===0 && r.body.can.erbil===true, JSON.stringify(r.body.can))
r = await get('wh-usa', 'view=loads'); ok('cargo USA-branch warehouse receives in the USA', JSON.stringify(r.body.can.origins)==='["usa"]', JSON.stringify(r.body.can))
r = await get('warehouse_uae', 'view=loads&origin=china'); ok('cargo loads can be filtered by origin', r.body.loads.length===1 && r.body.loads[0].mode==='sea' && r.body.loads[0].billing_unit==='cbm', JSON.stringify(r.body.loads))
r = await get('warehouse_uae', 'view=loads&mode=land'); ok('cargo loads can be filtered by mode', r.body.loads.length===3, JSON.stringify(r.body.loads.map(l=>l.load_code)))
ok('cargo old loads read as Dubai land', r.body.loads.every(l => l.origin==='dubai' && l.mode==='land' && l.billing_unit==='kg'), JSON.stringify(r.body.loads))

reset(); r = await post('wh-china', { action:'create_load', data:{ origin:'china', mode:'sea' } })
{ const w = fixtures.__writes.find(x => x.table==='cargo_loads' && x.op==='insert')?.v
  ok('cargo China sea load gets its own number, CBM billing, the sea carrier and the sea price list', r.status===200 && w?.load_code==='CN-SEA-2' && w.origin==='china' && w.mode==='sea' && w.billing_unit==='cbm' && w.carrier_name==='SEA FREIGHT' && w.carrier_rates.GENERAL===120 && !('SHEIN' in w.carrier_rates), JSON.stringify([r, w])) }
reset(); r = await post('admin', { action:'create_load', data:{ origin:'dubai', mode:'air' } })
{ const w = fixtures.__writes.find(x => x.table==='cargo_loads' && x.op==='insert')?.v
  ok('cargo Dubai air load is numbered DXB-AIR and billed per kg', w?.load_code==='DXB-AIR-1' && w.billing_unit==='kg' && w.carrier_name==='AIR CARGO' && w.carrier_rates.SHEIN===3, JSON.stringify(w)) }
reset(); r = await post('warehouse_uae', { action:'create_load', data:{ origin:'dubai', mode:'sea' } })
{ const w = fixtures.__writes.find(x => x.table==='cargo_loads' && x.op==='insert')?.v
  ok('cargo Dubai sea load is numbered DXB-SEA and billed per CBM', r.status===200 && w?.load_code==='DXB-SEA-1' && w.billing_unit==='cbm' && w.carrier_name==='SEA FREIGHT' && w.carrier_rates.GENERAL===60, JSON.stringify([r,w])) }
reset(); r = await post('admin', { action:'create_load', data:{ origin:'usa', mode:'air' } })
ok('cargo USA air load is numbered US-AIR', fixtures.__writes.find(x => x.table==='cargo_loads' && x.op==='insert')?.v.load_code==='US-AIR-1', JSON.stringify(fixtures.__writes))
for (const [o, m] of [['usa','sea'],['usa','land'],['china','land'],['mars','air']]) {
  reset(); r = await post('admin', { action:'create_load', data:{ origin:o, mode:m } }); ok(`cargo route ${o}/${m} is refused`, r.status===400 && !fixtures.__writes.some(x => x.table==='cargo_loads'), JSON.stringify(r))
}
for (const [who, o, m, want] of [['warehouse_uae','china','air',403],['wh-china','dubai','land',403],['wh-china','china','air',200],['warehouse_uae','dubai','air',200],['warehouse_uae','dubai','sea',200],['wh-usa','usa','air',200],['accountant','usa','air',200],['wh-erbil','dubai','land',403]]) {
  reset(); r = await post(who, { action:'create_load', data:{ origin:o, mode:m } }); ok(`cargo open ${o}/${m} load by ${who} -> ${want}`, r.status===want, JSON.stringify(r))
}
reset(); r = await post('wh-china', { action:'set_load_status', data:{ id:L1, status:'shipped' } }); ok('cargo China staff cannot ship a Dubai load', r.status===403, JSON.stringify(r))
reset(); r = await post('wh-china', { action:'set_load_status', data:{ id:L4, status:'shipped',pass:1 } }); ok('cargo China staff ship their own load', r.status===200, JSON.stringify(r))

// receiving into a China sea load: by CBM, China photos, China price list
reset(); r = await multipart('wh-china', { action:'receive', load_id:L4, gc_code:'GC-1001', item_type:'general', boxes:20, cbm:'1,255', received_on:'2026-12-11' }, [photo()])
{ const a = fixtures.__rpc.find(x => x.name==='cargo_receive_line_v2')?.args
  const n = fixtures.__writes.find(w => w.table==='customer_notifications')?.v
  ok('cargo China sea receipt sends CBM (3 decimals) and the China sea price', r.status===200 && a?.p_cbm===1.255 && a.p_rate_usd_per_kg===180 && a.p_item_type==='GENERAL' && a.p_tracking===null, JSON.stringify([r, a]))
  ok('cargo China photos are stored under the load and origin', fixtures.__uploads[0]?.path.startsWith(`cargo/${L4}/china/2026-12-11/`), JSON.stringify(fixtures.__uploads))
  ok('cargo China receipt tells the customer it was received in China by sea', n?.title==='کاڵاکانت لە چین وەرگیران' && n.body.includes('🚢 دەریایی') && /چین/.test(r.body.whatsapp_text) && /دەریایی/.test(r.body.whatsapp_text), JSON.stringify([n, r.body.whatsapp_text])) }
for (const [who, id, want] of [['warehouse_uae', L4, 403], ['wh-china', L1, 403], ['ops-dubai', L4, 403], ['super_admin', L4, 200], ['warehouse', L4, 200]]) {
  reset(); r = await multipart(who, { action:'dubai_receive', load_id:id, gc_code:'GC-1001', item_type:'GENERAL', boxes:1 })
  ok(`cargo receipt into ${id===L4 ? 'China' : 'Dubai'} load by ${who} -> ${want}`, r.status===want, JSON.stringify(r))
}
reset(); r = await multipart('accountant', { action:'receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:1 })
ok('cargo accountants do not receive goods', r.status===403, JSON.stringify(r))

// scanned parcels: tracking number, duplicate guard
reset(); r = await multipart('warehouse_uae', { action:'dubai_receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:1, tracking_number:' jte 300544429585 ', carrier:'J&T', read_method:'barcode' }, [photo()])
{ const a = fixtures.__rpc.find(x => x.name==='cargo_receive_reviewed_v1')?.args
  ok('cargo receipt records the scanned tracking number, carrier and how it was read', r.status===200 && a?.p_tracking==='JTE300544429585' && a.p_carrier==='J&T' && a.p_read_method==='barcode' && r.body.tracking_number==='JTE300544429585', JSON.stringify([r, a]))
  ok('cargo receipt WhatsApp text carries the tracking number', r.body.whatsapp_text.includes('JTE300544429585'), r.body.whatsapp_text) }
reset(); r = await multipart('warehouse_uae', { action:'dubai_receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:1, tracking_number:'JTE111222333', read_method:'nonsense' }, [photo()])
ok('cargo a parcel that was already received is refused with where it went, before any upload', r.status===409 && r.body.code==='duplicate_parcel' && r.body.parcel?.load_code==='53' && r.body.parcel.gc_code==='GC-1001' && r.body.parcel.customer_label==='Ahmad' && !('this_scan' in r.body.parcel) && !('receive_session' in r.body.parcel) && !fixtures.__uploads.length && !fixtures.__rpc.length, JSON.stringify(r))
reset(); r = await multipart('warehouse_uae', { action:'dubai_receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:1, tracking_number:'NEW123456', read_method:'nonsense' })
ok('cargo unknown read method is stored as manual', fixtures.__rpc.find(x => x.name==='cargo_receive_reviewed_v1')?.args.p_read_method==='manual', JSON.stringify(fixtures.__rpc))
reset(); fixtures.__rpcError = 'cargo_parcel_duplicate'
r = await multipart('warehouse_uae', { action:'dubai_receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:1, tracking_number:'RACE123456' }, [photo()])
ok('cargo a parcel received at the same moment elsewhere is refused and its photos removed', r.status===409 && r.body.code==='duplicate_parcel' && fixtures.__removed.length===1, JSON.stringify([r, fixtures.__removed]))
delete fixtures.__rpcError
for (const bad of ['<x>', 'ab', 'A'.repeat(61), 'JT E<1>']) {
  reset(); r = await multipart('warehouse_uae', { action:'dubai_receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:1, tracking_number:bad }, [photo()])
  ok(`cargo invalid tracking number ${JSON.stringify(bad).slice(0,20)} is refused before any upload`, r.status===400 && !fixtures.__uploads.length, JSON.stringify(r))
}
{
  reset()
  const locate = (role,code,extra={}) => post(role,{action:'locate_stock',data:{code,...extra}})
  const unit = { parcel_id:IT1,load_id:L1,load_code:'54',depot:'dubai',gc_code:'GC-1001',
    tracking:'JTE111222333',bin:'A-02-04',kind:'carrier',condition:'hold',phone:'private',amount_usd:34 }
  fixtures.gc_current_inventory = [unit,{...unit,parcel_id:IT2,tracking:'OTHER123',depot:'hawler'}]
  fixtures.__rpcResults.gc_depots = ['dubai']
  r = await locate('warehouse_uae','jte١١١۲۲۲۳۳۳')
  ok('stock finder normalizes scanner digits, returns the current shelf and hides private fields',
    r.status===200 && r.body.units?.length===1 && r.body.units[0].bin===unit.bin && r.body.units[0].condition==='hold' &&
    !JSON.stringify(r.body).match(/amount_usd|private/),JSON.stringify(r))
  for(const role of ['driver','finance','accountant','delivery']){
    r = await locate(role,unit.tracking)
    ok('stock finder denies '+role,r.status===403,JSON.stringify(r))
  }
  fixtures.__rpcResults.gc_depots = ['dubai','hawler']
  r = await locate('warehouse_uae','OTHER123',{depot:'hawler',p_actor:'admin'})
  ok('stock finder intersects role and database scope and ignores supplied staff and depot',
    r.status===200 && !r.body.units.length && !r.body.packed,JSON.stringify(r))
  r = await locate('warehouse_erbil','gc ٠١٠٠١')
  ok('a GC search only lists stock currently at the permitted depot',r.status===200 && r.body.units.length===1 &&
     r.body.units[0].tracking==='OTHER123' && r.body.code==='GC-1001',JSON.stringify(r))
  fixtures.cargo_parcels[0].packed_carton_id=IT3
  fixtures.gc_current_inventory=[{...unit,parcel_id:IT3,kind:'sticker',tracking:'GC-1001-ABCD1234ABCD-C001'}]
  r=await locate('warehouse_uae',unit.tracking)
  ok('a packed member resolves to one authorized outer label',r.status===200 && r.body.packed &&
    r.body.units.length===1 && r.body.units[0].id===IT3,JSON.stringify(r))
  r=await locate('warehouse_erbil',unit.tracking)
  ok('an out-of-scope outer label looks absent',r.status===200 && !r.body.packed && !r.body.units.length,JSON.stringify(r))
  fixtures.gc_current_inventory=Array.from({length:13},(_,i)=>({...unit,tracking:'TEST'+i}))
  r=await locate('warehouse_uae','GC-1001')
  ok('the GC finder pages twelve units at a time',r.status===200 && r.body.units.length===12 && r.body.more,JSON.stringify(r))
  r=await locate('warehouse_uae','GC-1001',{page:1})
  ok('the GC finder stops after the last unit',r.status===200 && r.body.units.length===1 && !r.body.more,JSON.stringify(r))
  for(const code of ['','BAD<CODE>','A\nB234','X'.repeat(61)]){
    r=await locate('warehouse_uae',code)
    ok('stock finder rejects a malformed or combined code',r.status===400,JSON.stringify(r))
  }
  r=await locate('warehouse_uae',unit.tracking,{page:1})
  ok('tracking search has no second page',r.status===400,JSON.stringify(r))
  fixtures.__rpcResults.gc_depots=[]
  r=await locate('admin',unit.tracking)
  ok('stock finder requires server authorization and has no write side effects',
    r.status===403 && !fixtures.__writes.length && !fixtures.__uploads.length && !fixtures.__removed.length &&
    fixtures.__rpc.every(x=>x.name==='gc_depots'), JSON.stringify(r))
  delete fixtures.gc_current_inventory
}
reset(); r = await get('warehouse_uae', 'view=parcel&tracking=jte111222333')
ok('cargo parcel lookup finds where a parcel went', r.status===200 && r.body.parcel?.load_code==='53' && r.body.parcel.item_type==='SHEIN' && r.body.parcel.origin==='dubai', JSON.stringify(r))
r = await get('warehouse_uae', 'view=parcel&tracking=UNKNOWN999'); ok('cargo parcel lookup of a new parcel is empty', r.status===200 && r.body.parcel===null, JSON.stringify(r))
r = await get('driver', 'view=parcel&tracking=JTE111222333'); ok('cargo parcel lookup is for warehouse staff', r.status===403, JSON.stringify(r))
r = await get('warehouse_uae', 'view=parcel&tracking=%3Cx%3E'); ok('cargo parcel lookup validates the number', r.status===400, JSON.stringify(r))
reset(); r = await get('warehouse_uae', `view=item&id=${IT1}`)
ok('cargo line detail lists its scanned parcels', r.body.parcels?.[0]?.tracking_number==='JTE111222333', JSON.stringify(r.body.parcels))

// pre-alerts: a number registered in advance names its owner when it is scanned
{
  const C2 = '99999999-9999-4999-8999-999999999999', PW = 'aaaaaaaa-1111-4111-8111-000000000001', PC = 'aaaaaaaa-1111-4111-8111-000000000002', PX = 'aaaaaaaa-1111-4111-8111-000000000003'
  const audited = (action) => { const w = fixtures.__writes.filter(x => x.table==='staff_activity_log' && x.v.action===`cargo.${action}`).pop(); return w ? JSON.parse(w.v.details) : null }
  const preset = () => {
    reset()
    fixtures.customer_directory = [...fixtures.customer_directory, { id:C2, gc_code:'GC-2002', normalized_gc_code:'GC-2002', code:'GC-2002', name:'Sara', whatsapp_phone:null, auth_user_id:null, is_active:true },
      { id:'inactive-c', gc_code:'GC-3003', normalized_gc_code:'GC-3003', code:'GC-3003', name:'Gone', is_active:false }]
    fixtures.cargo_parcels[0].directory_customer_id = C1
    fixtures.cargo_prealerts = [
      { id:PW, directory_customer_id:C1, tracking_number:'300544429585', origin:'dubai', description:'shein dress', expected_boxes:2, status:'waiting', created_at:'2026-12-12T08:00:00Z', created_by_user:'cust-user-1' },
      { id:PC, directory_customer_id:C1, tracking_number:'CANCEL12345', origin:'dubai', status:'cancelled', cancelled_at:'x', created_at:'2026-12-11T08:00:00Z' },
      { id:PX, directory_customer_id:C2, tracking_number:'JTE111222333', origin:'dubai', status:'waiting', created_at:'2026-12-10T08:00:00Z', created_by_staff:'warehouse_uae' },
      { id:'pre-china', directory_customer_id:C2, tracking_number:'CN0000001', origin:'china', status:'waiting', created_at:'2026-12-09T08:00:00Z' },
    ]
    fixtures.__rpcResults.cargo_prealert_add = (a) => a.p_trackings.map((t) => ({ tracking_number:t, result:t === 'JTE111222333' ? 'taken' : t.startsWith('ZZ') ? 'invalid' : 'added', prealert_id:t === 'JTE111222333' || t.startsWith('ZZ') ? null : 'new-' + t }))
  }
  preset(); r = await get('warehouse_uae', 'view=parcel&tracking=' + encodeURIComponent('٣٠٠٥٤٤٤٢٩٥٨٥'))
  ok('cargo parcel lookup of a pre-alerted number names its owner (typed in Kurdish digits)', r.status===200 && r.body.parcel===null && r.body.prealert?.customer?.gc_code==='GC-1001' && r.body.prealert.customer.name==='Ahmad' && r.body.prealert.description==='shein dress' && r.body.prealert.expected_boxes===2 && r.body.prealert.added_by==='customer' && r.body.prealert.tracking_number==='300544429585', JSON.stringify(r))
  r = await get('warehouse_uae', 'view=parcel&tracking=' + encodeURIComponent('‏300544429585‎'))
  ok('cargo tracking numbers copied with invisible direction marks still match', r.status===200 && r.body.prealert?.id===PW, JSON.stringify(r))
  r = await get('warehouse_uae', 'view=parcel&tracking=JTE111222333')
  ok('cargo a parcel that was already received shows the parcel, not the pre-alert', r.status===200 && r.body.parcel?.load_code==='53' && r.body.prealert===null, JSON.stringify(r))
  r = await get('warehouse_uae', 'view=parcel&tracking=CANCEL12345')
  ok('cargo a cancelled pre-alert names nobody', r.status===200 && r.body.parcel===null && r.body.prealert===null, JSON.stringify(r))

  // receive: the owner comes from the pre-alert when the label has no code
  preset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, item_type:'SHEIN', boxes:2, tracking_number:'300544429585', read_method:'barcode' }, [photo()])
  { const a = fixtures.__rpc.find(x => x.name==='cargo_receive_reviewed_v1')?.args
    ok('cargo receipt with only a pre-alerted number goes to its owner', r.status===200 && a?.p_customer_id===C1 && a.p_gc_code==='GC-1001' && a.p_label==='Ahmad' && a.p_tracking==='300544429585' && r.body.customer?.gc_code==='GC-1001', JSON.stringify([r.status, a, r.body.customer]))
    ok('cargo receipt reports the pre-alert as matched and audits it', r.body.prealert?.matched===true && r.body.prealert.id===PW && audited('dubai_received')?.prealert==='matched', JSON.stringify([r.body.prealert, audited('dubai_received')])) }
  preset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-2002', item_type:'SHEIN', boxes:1, tracking_number:'300544429585', prealert_ok:'1', prealert_gc:'GC-1001' }, [photo()])
  { const a = fixtures.__rpc.find(x => x.name==='cargo_receive_reviewed_v1')?.args
    ok('cargo receipt under another GC code follows the label and names the pre-alert owner', r.status===200 && a?.p_customer_id===C2 && r.body.prealert?.matched===false && r.body.prealert.owner?.gc_code==='GC-1001' && audited('dubai_received')?.prealert==='other_customer', JSON.stringify([a?.p_customer_id, r.body.prealert])) }
  preset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, customer_label:'Walk-in', item_type:'SHEIN', boxes:1, tracking_number:'300544429585', prealert_ok:'1', prealert_gc:'GC-1001' }, [photo()])
  { const a = fixtures.__rpc.find(x => x.name==='cargo_receive_reviewed_v1')?.args
    ok('cargo receipt with a typed name keeps the name and flags the pre-alert', r.status===200 && a?.p_customer_id===null && a.p_label==='Walk-in' && r.body.prealert?.matched===false, JSON.stringify([a, r.body.prealert])) }
  preset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'1001', item_type:'SHEIN', boxes:1, tracking_number:'300544429585' }, [photo()])
  ok('cargo receipt with the same GC code matches the pre-alert', r.status===200 && r.body.prealert?.matched===true, JSON.stringify(r.body.prealert))
  preset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, item_type:'SHEIN', boxes:1, tracking_number:'NOPRE12345' }, [photo()])
  ok('cargo receipt of an unknown number without a code or name is still refused', r.status===400 && !fixtures.__rpc.some(x => ['cargo_receive_line_v2','cargo_receive_reviewed_v1'].includes(x.name)), JSON.stringify(r))
  preset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:1, tracking_number:'NOPRE12345' }, [photo()])
  ok('cargo receipt without a pre-alert carries none', r.status===200 && r.body.prealert===null && !('prealert' in (audited('dubai_received') || {})), JSON.stringify(r.body.prealert))

  const typed = {action:'receive',load_id:L1,gc_code:'GC-2002',item_type:'SHEIN',boxes:1,tracking_number:'300544429585'}
  for (const extra of [{},{prealert_ok:'1'},{prealert_ok:'1',prealert_gc:'GC-901'}]) {
    preset(); r=await multipart('warehouse_uae',{...typed,...extra},[photo()])
    ok('a single scan cannot override a changed or unconfirmed pre-alert',r.status===409 && r.body.code==='prealert_other_customer' && !fixtures.__rpc.length && !fixtures.__uploads.length,JSON.stringify(r))
  }
  const mismatch = {...typed,tracking_number:'JTE300000000555',scan_source:'camera',label_gc:'gc-1001'}
  preset(); r=await multipart('warehouse_uae',mismatch)
  ok('different printed customer requires a decision',r.status===400 && !fixtures.__rpc.length, JSON.stringify(r))
  preset(); r=await multipart('warehouse_uae',{...mismatch,scan_decision:'accepted',scan_reason:'match'})
  const evidence = fixtures.__rpc.find(x=>x.name==='cargo_receive_reviewed_v1')?.args.p_review
  ok('server derives other GC from normalized evidence, never an asserted match',r.status===200 && evidence?.reason==='other' && evidence?.selected==='GC-2002' && evidence.codes[0]==='GC-1001' && evidence.accepted, JSON.stringify(evidence))
  preset(); r=await multipart('warehouse_uae',{...typed,tracking_number:'JTE300000000555',bulk:'1'})
  ok('bulk receipt needs its original scan session',r.status===400 && !fixtures.__rpc.length,JSON.stringify(r))

  // camera scan of one customer's many parcels (bulk): no notice per parcel, numbers pre-registered for someone else are held
  const SESSION = 'bbbbbbbb-2222-4222-8222-000000000001'
  // Reads that wait on the same event loop turn form one group. There
  // are no wall-clock thresholds on these branch and pricing checks.
  const timedReceive = { action:'receive', gc_code:'GC-1001', boxes:1, tracking_number:'JTE900000000808', bulk:'1', session:SESSION }
  for (const [role, load_id, item_type, expected] of [['warehouse_uae',L1,'SHEIN',1.25],['wh-china',L4,'GENERAL',180]]) {
    preset()
    const reads = ['cargo_parcels','cargo_prealerts','customer_directory','cargo_customer_rates','cargo_rate_card']
    const rounds = []
    let current
    fixtures.__waitRead = async table => {
      if (!reads.includes(table)) return
      if (!current) {
        const work = []
        rounds.push(work)
        current = {work, pending:new Promise(resolve => setImmediate(() => { current=null; resolve() }))}
      }
      current.work.push(table)
      await current.pending
    }
    try {
      r = await multipart(role,{...timedReceive,load_id,item_type})
    } finally { delete fixtures.__waitRead }
    const row = fixtures.__rpc.find(x=>x.name==='cargo_receive_reviewed_v1')?.args
    ok(`cargo ${role} validates ownership then prices in two independent read groups`,
      r.status===200 && row?.p_rate_usd_per_kg===expected && rounds.length===2 &&
      rounds[0].sort().join()===reads.slice(0,3).sort().join() && rounds[1].sort().join()===reads.slice(3).sort().join(), JSON.stringify([rounds,r.status,row?.p_rate_usd_per_kg]))
  }
  preset(); fixtures.__dbError='cargo_prealerts'
  r = await multipart('warehouse_uae',{...timedReceive,load_id:L1,item_type:'SHEIN',tracking_number:'JTE111222333'})
  ok('duplicate wins over unavailable pre-alert lookup',r.status===409 && r.body.code==='duplicate_parcel' && !fixtures.__rpc.length && !fixtures.__uploads.length, JSON.stringify(r))
  r = await get('warehouse_uae','view=parcel&tracking=JTE111222333')
  ok('duplicate lookup does not expose a pre-alert or fail if it is down',r.status===200 && r.body.parcel?.tracking_number==='JTE111222333' && !r.body.prealert, JSON.stringify(r))
  delete fixtures.__dbError
  for (const table of ['cargo_prealerts','cargo_parcels','customer_directory','cargo_customer_rates']) {
    preset(); fixtures.__dbError = table
    r = await multipart('warehouse_uae',{...timedReceive,load_id:L1,item_type:'SHEIN'},[photo()])
    delete fixtures.__dbError
    ok(`cargo ${table} failure holds intake before uploading or writing`,
      r.status===500 && !fixtures.__rpc.length && !fixtures.__uploads.length && !fixtures.__writes.length, JSON.stringify(r))
  }
  preset(); fixtures.__dbError='cargo_rate_card'
  fixtures.cargo_customer_rates[0].sell_usd_per_kg=0
  r = await multipart('warehouse_uae',{...timedReceive,load_id:L1,item_type:'SHEIN'})
  ok('a specific zero price still wins when the default is unavailable',r.status===200 &&
    fixtures.__rpc.find(x=>x.name==='cargo_receive_reviewed_v1')?.args.p_rate_usd_per_kg===0,JSON.stringify(r))
  preset(); r = await multipart('wh-china',{...timedReceive,load_id:L4,item_type:'GENERAL'})
  delete fixtures.__dbError
  ok('an unavailable default without a specific price blocks receipt',r.status===500 && !fixtures.__rpc.length,JSON.stringify(r))
  preset(); fixtures.__dbError='cargo_customer_rates'
  r = await get('super_admin','view=rates&origin=dubai&mode=land&names_only=1')
  ok('type list loads on its own without customer rates, amounts or names',
    r.status===200 && !r.body.customer_rates && r.body.types?.[0]?.item_type==='SHEIN' && r.body.types.every(t=>Object.keys(t).length===1),JSON.stringify(r))
  r = await get('super_admin','view=customer&code=GC-1001&intake=1')
  delete fixtures.__dbError
  ok('intake lookup omits private rate history for managers too',r.status===200 && r.body.customer?.gc_code==='GC-1001' && !r.body.customer.rates,JSON.stringify(r))
  for (const origin of ['https://globallcloud.com','https://globall-cloud.pages.dev','https://other.invalid']) {
    const options=await h(new Request('https://x.test/functions/v1/cargo-loads',{method:'OPTIONS',headers:{origin}}))
    ok(`only an approved preflight may reuse CORS checks for ${origin}`,
      options.headers.get('access-control-max-age')===(origin.endsWith('.invalid')?null:'600') &&
      options.headers.get('cache-control')==='no-store' && options.headers.get('vary')==='Origin' &&
      (options.headers.get('access-control-allow-origin')===origin)===!origin.endsWith('.invalid'))
  }

  const notices = () => fixtures.__writes.filter(w => w.table==='customer_notifications')
  for (const bulk of [true,false]) {
    preset()
    r=await multipart('warehouse_uae',{action:'receive',load_id:L1,gc_code:'GC-1001',expected_customer_id:C2,
      item_type:'SHEIN',pieces:1,tracking_number:'JTE900000000101',...(bulk?{bulk:'1',session:SESSION}:{})},[photo()])
    ok('Dubai unknown ownership stops '+(bulk?'a replay':'a single receipt')+' before uploading or receiving',
      r.status===409 && r.body.code==='scan_customer_changed' && !notices().length && !fixtures.__uploads?.length &&
      !fixtures.__rpc.some(x=>x.name.startsWith('cargo_receive')),JSON.stringify(r))
  }
  preset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:0, pieces:1, tracking_number:'JTE900000000101', carrier:'J&T', read_method:'barcode', bulk:'1', session:SESSION })
  { const a = fixtures.__rpc.find(x => x.name==='cargo_receive_reviewed_v1')?.args
    ok('cargo bulk receipt records the parcel as one piece for the chosen customer', r.status===200 && a?.p_customer_id===C1 && a.p_boxes===0 && a.p_pieces===1 && a.p_tracking==='JTE900000000101' && a.p_read_method==='barcode', JSON.stringify([r.status, a]))
    ok('cargo bulk receipt sends no portal notice per parcel', !notices().length && r.body.notification?.queued===false && r.body.notification.deferred===true && r.body.notification.linked===true, JSON.stringify([r.body.notification, notices()]))
    ok('cargo bulk receipt is audited with its scan session', audited('dubai_received')?.bulk===true && audited('dubai_received').session===SESSION, JSON.stringify(audited('dubai_received'))) }
  preset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-2002', item_type:'SHEIN', pieces:1, tracking_number:'300544429585', bulk:'1', session:SESSION })
  ok('cargo bulk receipt holds a number pre-registered for another customer, writing nothing', r.status===409 && r.body.code==='prealert_other_customer' && r.body.owner?.gc_code==='GC-1001' && r.body.owner.name==='Ahmad' && r.body.tracking_number==='300544429585'
    && !fixtures.__rpc.some(x => ['cargo_receive_line_v2','cargo_receive_reviewed_v1'].includes(x.name)) && !fixtures.__writes.length, JSON.stringify([r, fixtures.__writes]))
  preset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, customer_label:'Walk-in', item_type:'SHEIN', pieces:1, tracking_number:'300544429585', bulk:'1', session:SESSION })
  ok('cargo bulk receipt for a typed name also holds a pre-registered number', r.status===409 && r.body.code==='prealert_other_customer', JSON.stringify(r))
  preset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-2002', item_type:'SHEIN', pieces:1, tracking_number:'300544429585', bulk:'1', session:SESSION, prealert_ok:'1', prealert_gc:'GC-1001' })
  { const a = fixtures.__rpc.find(x => x.name==='cargo_receive_reviewed_v1')?.args
    ok('cargo bulk receipt goes to the chosen customer once staff confirm', r.status===200 && a?.p_customer_id===C2 && r.body.prealert?.matched===false && audited('dubai_received')?.prealert==='other_customer', JSON.stringify([r.status, a?.p_customer_id, r.body.prealert]))
    ok('cargo bulk receipt keeps the scan id with the parcel', a?.p_session===SESSION, JSON.stringify(a)) }
  preset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', pieces:1, tracking_number:'300544429585', bulk:'1', session:SESSION })
  ok('cargo bulk receipt of the customer\'s own pre-registered number goes through as matched', r.status===200 && r.body.prealert?.matched===true, JSON.stringify(r.body.prealert))
  preset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:2, tracking_number:'NOPRE22222', bulk:'1', session:SESSION, stickers:'1' })
  ok('cargo bulk receipt prints no stickers', r.status===200 && r.body.sticker_set===null && audited('dubai_received')?.stickers===0, JSON.stringify(r.body))
  preset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', pieces:1, tracking_number:'NOPRE33333', bulk:'1', session:'not-a-session' })
  ok('cargo bulk receipt with a broken session id is refused before any write', r.status===400 && !fixtures.__rpc.some(x => ['cargo_receive_line_v2','cargo_receive_reviewed_v1'].includes(x.name)), JSON.stringify(r))
  preset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', pieces:1, tracking_number:'JTE111222333', bulk:'1', session:SESSION })
  ok('cargo bulk receipt of a parcel received before says where it is, and that it was not in this scan', r.status===409 && r.body.code==='duplicate_parcel' && r.body.parcel?.load_code==='53' && r.body.parcel.this_scan===false && !('receive_session' in r.body.parcel), JSON.stringify(r))
  // The first answer was lost: the parcel is already there, received in this same scan.
  preset(); fixtures.cargo_parcels.push({ tracking_number:'JTE300000000009', carrier:'J&T', load_id:L1, item_id:IT1, gc_code:'GC-1001', received_on:'2026-12-14', read_method:'barcode', created_at:'2026-12-14T09:00:00Z', receive_session:SESSION })
  r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', pieces:1, tracking_number:'JTE300000000009', bulk:'1', session:SESSION })
  ok('cargo bulk receipt sent again after a lost answer says the parcel was received in this scan', r.status===409 && r.body.code==='duplicate_parcel' && r.body.parcel?.this_scan===true && !fixtures.__rpc.some(x => ['cargo_receive_line_v2','cargo_receive_reviewed_v1'].includes(x.name)), JSON.stringify(r))
  r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', pieces:1, tracking_number:'JTE300000000009', bulk:'1', session:'bbbbbbbb-2222-4222-8222-000000000002' })
  ok('cargo bulk receipt in another scan does not take that parcel for its own', r.status===409 && r.body.parcel?.this_scan===false, JSON.stringify(r))

  // the summary at the end of the scan: one notice and one WhatsApp text
  const IT9 = 'cccccccc-3333-4333-8333-000000000009'
  const scanned = () => {
    preset()
    fixtures.cargo_load_items.push({ id:IT9, load_id:L1, directory_customer_id:C1, gc_code:'GC-1001', customer_label:'Ahmad', item_type:'SHEIN', boxes:0, pieces:3, customer_key:C1, dubai_photos:[], erbil_photos:[] })
    fixtures.cargo_parcels.push(...['JTE300000000001', 'JTE300000000002', 'JTE300000000003'].map((t) => ({ tracking_number:t, carrier:'J&T', load_id:L1, item_id:IT9, gc_code:'GC-1001', created_by:'warehouse_uae', created_at:'2026-12-14T09:00:00Z', receive_session:SESSION })))
  }
  // the phone sends the numbers it saved; one of them never reached this line
  const trackings = ['JTE300000000001', ' jte300000000002 ', 'JTE300000000003', 'JTE300000000003', 'JTE399999999999']
  scanned(); r = await post('warehouse_uae', { action:'receive_summary', item_id:IT9, session:SESSION, trackings })
  { const n = notices()
    ok('cargo scan summary counts the parcels this staff member put on the line', r.status===200 && r.body.parcels===3, JSON.stringify(r))
    ok('cargo scan summary sends one portal notice keyed to the scan', n.length===1 && n[0].op==='upsert' && n[0].v.customer_user_id==='cust-user-1' && n[0].v.event_key===`cargo:${IT9}:dubai:scan:${SESSION}` && n[0].v.title.startsWith('3 پارسێلت') && n[0].v.body.includes('3 پارسێل'), JSON.stringify(n))
    ok('cargo scan summary shows the received pieces without an empty carton count',
      /✅ 3 پارسێلت لە دوبەی وەرگیران/.test(r.body.whatsapp_text) && r.body.whatsapp_text.includes('کۆی ئەم جۆرە لەم بارەدا · 3 دانە')
      && !/کارتۆن|\$|IQD/.test(r.body.whatsapp_text) && n[0].v.body.endsWith('· 3 دانە') && !n[0].v.body.includes('کارتۆن'), r.body.whatsapp_text)
    ok('cargo scan summary says how many pre-registered numbers of the customer still wait', r.body.prealerts_waiting===1 && r.body.customer?.gc_code==='GC-1001', JSON.stringify([r.body.prealerts_waiting, r.body.customer]))
    ok('cargo scan summary is written to the activity log', audited('dubai_scan_summary')?.parcels===3 && audited('dubai_scan_summary').session===SESSION, JSON.stringify(audited('dubai_scan_summary'))) }
  for (const anchor of [IT9,IT1]) {
    scanned()
    for (const p of fixtures.cargo_parcels.filter(p=>p.item_id===IT9)) {
      Object.assign(p,{packed_carton_id:IT2,packed_anchor:anchor,packed_code:'GC-1001-ABCD12345678-C001'})
    }
    r = await post('warehouse_uae', {action:'receive_summary',item_id:IT9,session:SESSION,trackings})
    const totals = 'کۆی ئەم جۆرە لەم بارەدا · 1 کارتۆن · 3 دانە'
    ok('packed scan summary counts its carton once, including on a shared line '+(anchor===IT1),
      r.status===200 && r.body.whatsapp_text.endsWith(totals) && notices()[0]?.v.body.endsWith(totals)
      && r.body.item.declared_boxes===0 && r.body.item.boxes+r.body.item.shared_cartons===1, JSON.stringify(r.body))
  }
  // Parcels of the same customer and line received before (in another scan, or one by one) are
  // never counted, even if the phone lists them.
  scanned(); fixtures.cargo_parcels.push(
    { tracking_number:'JTE300000000004', carrier:'J&T', load_id:L1, item_id:IT9, gc_code:'GC-1001', created_by:'warehouse_uae', created_at:'2026-12-13T09:00:00Z', receive_session:'bbbbbbbb-2222-4222-8222-000000000002' },
    { tracking_number:'JTE300000000005', carrier:'J&T', load_id:L1, item_id:IT9, gc_code:'GC-1001', created_by:'warehouse_uae', created_at:'2026-12-13T09:00:00Z', receive_session:null })
  r = await post('warehouse_uae', { action:'receive_summary', item_id:IT9, session:SESSION, trackings:[...trackings, 'JTE300000000004', 'JTE300000000005'] })
  ok('cargo scan summary counts only the parcels this scan received', r.status===200 && r.body.parcels===3 && notices().length===1 && notices()[0].v.title.startsWith('3 پارسێلت')
    && fixtures.__eqs.some((e) => e.table==='cargo_parcels' && e.col==='receive_session' && e.val===SESSION), JSON.stringify([r.body.parcels, notices()]))
  scanned(); r = await post('warehouse_uae', { action:'receive_summary', item_id:IT9, session:SESSION, trackings })
  ok('cargo scan summary sent twice for the same scan keeps the same notice key', r.status===200 && notices().length===1 && notices()[0].v.event_key===`cargo:${IT9}:dubai:scan:${SESSION}`, JSON.stringify(notices()))
  // the notice could not be saved: the phone is told, so it sends the summary again for the same scan
  scanned(); fixtures.__dbError = 'customer_notifications'
  r = await post('warehouse_uae', { action:'receive_summary', item_id:IT9, session:SESSION, trackings })
  delete fixtures.__dbError
  ok('cargo scan summary whose notice was not saved answers 503 (notice_not_saved) so it is sent again', r.status===503 && r.body.code==='notice_not_saved' && !audited('dubai_scan_summary'), JSON.stringify(r))
  r = await post('warehouse_uae', { action:'receive_summary', item_id:IT9, session:SESSION, trackings })
  ok('cargo scan summary sent again after that saves the notice with the same scan key', r.status===200 && r.body.parcels===3 && r.body.notification?.queued===true
    && notices().length===2 && notices().every((n) => n.v.event_key===`cargo:${IT9}:dubai:scan:${SESSION}`) && audited('dubai_scan_summary')?.notified===true, JSON.stringify([r.status, notices()]))
  scanned(); fixtures.customer_directory.forEach((c) => { if (c.id===C1) c.__auth = c.auth_user_id, c.auth_user_id = null })
  r = await post('warehouse_uae', { action:'receive_summary', item_id:IT9, session:SESSION, trackings })
  fixtures.customer_directory.forEach((c) => { if (c.id===C1 && '__auth' in c) { c.auth_user_id = c.__auth; delete c.__auth } })
  ok('cargo scan summary for a customer without a portal account still answers 200 with the WhatsApp text', r.status===200 && r.body.parcels===3 && r.body.notification?.linked===false && Boolean(r.body.whatsapp_text) && !notices().length, JSON.stringify(r))
  scanned(); fixtures.cargo_parcels.forEach((p) => { if (p.item_id===IT9) p.created_by = 'someone-else' })
  r = await post('warehouse_uae', { action:'receive_summary', item_id:IT9, session:SESSION, trackings })
  ok('cargo scan summary with nothing scanned sends nothing', r.status===200 && r.body.parcels===0 && r.body.whatsapp_text===null && !notices().length && !audited('dubai_scan_summary'), JSON.stringify(r))
  for (const [who, body, want] of [
    ['warehouse_erbil', { item_id:IT9, session:SESSION, trackings }, 403],
    ['accountant', { item_id:IT9, session:SESSION, trackings }, 403],
    ['wh-china', { item_id:IT9, session:SESSION, trackings }, 403],
    ['warehouse_uae', { item_id:IT9, trackings }, 400],
    ['warehouse_uae', { item_id:IT9, session:'x', trackings }, 400],
    ['warehouse_uae', { item_id:IT9, session:SESSION }, 400],
    ['warehouse_uae', { item_id:IT9, session:SESSION, trackings:[] }, 400],
    ['warehouse_uae', { item_id:IT9, session:SESSION, trackings:Array.from({ length:5001 }, (_, i) => 'JTE3' + String(i).padStart(11, '0')) }, 400],
    ['warehouse_uae', { item_id:'nope', session:SESSION, trackings }, 400],
  ]) { scanned(); r = await post(who, { action:'receive_summary', ...body }); ok(`cargo scan summary by ${who} with ${Object.keys(body).join('+')} -> ${want}`, r.status===want && !notices().length, JSON.stringify(r)) }

  // The preview never calls the notice writer. A review is valid only for
  // the exact same receipt line, operator, account and set of waybills.
  {
    const session = '2bf24ab1-e6c5-8dba-9fd9-0d897d840001'
    const batch = {session, load_id:L1, item_id:IT9, gc_code:'GC-1001', directory_customer_id:C1, item_type:'SHEIN',
      trackings:['JTE300000000001','JTE300000000002','JTE300000000003']}
    const setup = () => {
      scanned()
      const row = fixtures.cargo_load_items.find(i=>i.id===IT9)
      row.updated_at = '2026-12-31T00:00:00Z'
      row.dubai_photos = [{path:'private/first.jpg'}, {path:'private/second.jpg'}]
      const ps = fixtures.cargo_parcels.filter(p=>p.item_id===IT9)
      ps.forEach((p,n)=>{p.kind='carrier';p.directory_customer_id=C1;p.receive_session=session;p.photo_path=row.dubai_photos[n]?.path || null})
      return {row,ps}
    }
    const preview = (changes={},who='warehouse_uae')=>post(who,{action:'review_receive', ...batch, ...changes})
    const send = (review_key,changes={})=>post('warehouse_uae',{action:'receive_summary', ...batch, review_key, ...changes})
    setup()
    const first=await preview()
    const key=first.body.review_key
    ok('Dubai final review reads two photographed waybills and one manual tracking with no write or signed link',
      first.status===200 && key?.length===64 && first.body.parcels===3 && first.body.photo_trackings.join()===batch.trackings.slice(0,2).join()
      && first.body.customer?.has_account && !first.body.notification && !first.body.whatsapp_text &&
      !JSON.stringify(first.body).includes('private/') && !notices().length && !audited('dubai_scan_summary'),JSON.stringify(first))
    const openPhoto=(tracking,review_key=key,who)=>preview({photo_tracking:tracking,review_key},who)
    const signedBefore=(fixtures.__signed || []).length
    const photo=await openPhoto(batch.trackings[1])
    ok('Dubai photo review signs only the selected waybill without exposing other labels',photo.status===200 &&
      photo.body.photo_url?.endsWith('/private/second.jpg') && photo.body.photo_tracking===batch.trackings[1] &&
      photo.body.item_id===IT9 && photo.body.review_key===key && !JSON.stringify(photo.body).includes('first.jpg') &&
      !photo.body.whatsapp_text && !notices().length && !audited('dubai_scan_summary'), JSON.stringify(photo))
    ok('Dubai photo review refuses manual codes, untrusted paths, stale keys, another operator and send actions',
      (await openPhoto(batch.trackings[2])).status===409 && (await openPhoto('private/second.jpg')).status===409 &&
      (await openPhoto(batch.trackings[1],'changed')).status===409 &&
      (await openPhoto(batch.trackings[0],key,'warehouse_erbil')).status===403 &&
      (await send(key,{photo_tracking:batch.trackings[1]})).status===409 &&
      fixtures.__signed.length===signedBefore+1 && !notices().length)
    const swapped=setup()
    ;[swapped.ps[0].photo_path,swapped.ps[1].photo_path]=[swapped.ps[1].photo_path,swapped.ps[0].photo_path]
    ok('A changed association invalidates a preview even if both tracking numbers still have photos',
      (await openPhoto(batch.trackings[0])).status===409 && (await send(key)).status===409 && !notices().length)
    const erbilLine=setup()
    erbilLine.row.registered_in_erbil=true
    ok('An Erbil-registered line is excluded from Dubai review, photo access and confirmation',
      (await preview()).status===409 && (await openPhoto(batch.trackings[0])).status===409 &&
      (await send(key)).status===409 && !notices().length)
    setup()
    for(const [label,changes] of Object.entries({
      'wrong owner':{gc_code:'GC-2002'},'wrong customer':{directory_customer_id:C2},'wrong load':{load_id:L2},
      'wrong type':{item_type:'OTHER'},'missing waybill':{trackings:batch.trackings.slice(1)},
      'extra waybill':{trackings:[...batch.trackings,'JTE300000000004']},
      'duplicate':{trackings:[...batch.trackings,batch.trackings[0]]},
    })) {
      const p=await preview(changes), s=await send(key,changes)
      ok('Dubai preview and approval reject '+label,p.status===409 && s.status===409 && !notices().length,JSON.stringify([p,s]))
    }
    ok('Dubai review is unavailable to Erbil and another receiving operator',
      (await preview({},'warehouse_erbil')).status===403 && (await preview({},'admin')).status===409)
    ok('Dubai a stale browser cannot automatically summarize a review session',
      (await send(undefined)).status===409 && (await send('stale')).status===409 && !notices().length)
    for(const [label,change] of [
      ['new unit split',({row})=>{row.pieces=2;row.boxes=1}],
      ['new revision',({row})=>{row.updated_at='2027-01-01T00:00:00Z'}],
      ['withdrawn image',({row})=>row.dubai_photos.pop()],
      ['different receiving staff',({ps})=>{ps[1].created_by='other'}],
      ['wrong parcel customer',({ps})=>{ps[0].directory_customer_id=C2}],
      ['non-carrier label',({ps})=>{ps[0].kind='sticker'}],
      ['moved parcel',({ps})=>{ps[0].item_id=IT1}],
      ['closed load',()=>{fixtures.cargo_loads[0].status='shipped'}],
      ['relinked account',()=>{fixtures.customer_directory=fixtures.customer_directory.map(c=>c.id===C1?{...c,auth_user_id:'other-user'}:c)}],
    ]) {
      change(setup())
      const result=await send(key)
      ok('Dubai approval stops a '+label+' before any notice',result.status===409 && result.body.code==='scan_changed'
        && !notices().length && !audited('dubai_scan_summary'), JSON.stringify(result))
    }
    setup()
    const confirmed=await send(key)
    ok('Dubai approval uses the existing one-per-session portal key and returns the reviewed numbers',
      confirmed.status===200 && confirmed.body.review_key===key && confirmed.body.notification.queued &&
      notices().length===1 && notices()[0].v.event_key==='cargo:'+IT9+':dubai:scan:'+session && audited('dubai_scan_summary')?.parcels===3,JSON.stringify(confirmed))
    const {row,ps}=setup()
    row.directory_customer_id=row.gc_code=null
    row.customer_label='Walk in'
    ps.forEach(p=>{p.gc_code=p.directory_customer_id=null})
    const named={gc_code:null,directory_customer_id:null,customer_label:'Walk in'}
    const draft=await preview(named)
    const ack=await send(draft.body.review_key,named)
    ok('Dubai named review finishes with no customer account or portal notice',draft.status===200 && ack.status===200 &&
      !ack.body.customer && ack.body.whatsapp_text && !ack.body.notification.queued && !notices().length,JSON.stringify([draft,ack]))
    const many=setup()
    const codes=Array.from({length:1000},(_,i)=>'JTE8'+String(i).padStart(11,'0'))
    fixtures.cargo_parcels=codes.map((tracking_number,i)=>({...many.ps[0],tracking_number,photo_path:'private/'+i}))
    many.row.pieces=1000
    many.row.dubai_photos=fixtures.cargo_parcels.map(p=>p.photo_path)
    const large=await preview({trackings:codes})
    ok('Dubai review reads 1000 distinct waybills and 1000 photo links across pages without sending',
      large.status===200 && large.body.parcels===1000 && large.body.photo_trackings.join()===codes.join() && !notices().length, String(large.status))
  }

  // the waiting list
  preset(); r = await get('warehouse_uae', 'view=prealerts')
  ok('cargo pre-alert list: Dubai staff see the numbers expected in Dubai', r.status===200 && r.body.prealerts.map(p => p.id).sort().join()===[PW, PX].sort().join() && JSON.stringify(r.body.origins)==='["dubai"]', JSON.stringify(r.body))
  { const w = r.body.prealerts.find(p => p.id===PW), x = r.body.prealerts.find(p => p.id===PX)
    ok('cargo pre-alert list: each number with its customer', w.customer?.gc_code==='GC-1001' && w.customer.has_account===true && w.received_for_other===null && x.added_by==='staff' && x.customer?.gc_code==='GC-2002', JSON.stringify([w, x]))
    ok('cargo pre-alert list: a number received for someone else is flagged with where it went', x.received_for_other?.gc_code==='GC-1001' && x.received_for_other.load_code==='53', JSON.stringify(x)) }
  r = await get('accountant', 'view=prealerts'); ok('cargo pre-alert list: managers see every origin', r.status===200 && r.body.prealerts.length===3 && r.body.origins.length===3, JSON.stringify(r.body.origins))
  r = await get('accountant', 'view=prealerts&origin=china'); ok('cargo pre-alert list can be narrowed to one origin', r.status===200 && r.body.prealerts.map(p => p.id).join()==='pre-china', JSON.stringify(r.body))
  r = await get('warehouse_uae', 'view=prealerts&origin=china'); ok('cargo pre-alert list: Dubai staff cannot open China\'s list', r.status===403, JSON.stringify(r))
  r = await get('warehouse_uae', 'view=prealerts&origin=mars'); ok('cargo pre-alert list refuses an unknown origin', r.status===400, JSON.stringify(r))
  for (const who of ['driver', 'delivery', 'warehouse_erbil', 'finance']) { r = await get(who, 'view=prealerts'); ok(`cargo pre-alert list is closed to ${who}`, r.status===403, JSON.stringify(r)) }

  // staff add numbers for a customer
  preset(); r = await post('warehouse_uae', { action:'prealert_add', data:{ gc_code:'gc 1001', tracking_numbers:'aa 1234\n٣٣٣٣٣٣\nAA1234\nJTE111222333\nzz', description:' two\tbags ', expected_boxes:'2' } })
  { const a = fixtures.__rpc.find(x => x.name==='cargo_prealert_add')?.args
    ok('cargo staff pre-alert: sent for the customer, by this staff member, with clean unique numbers', r.status===200 && a?.p_customer_id===C1 && a.p_staff_id==='warehouse_uae' && a.p_user_id===null && JSON.stringify(a.p_trackings)==='["AA1234","333333","JTE111222333","ZZ"]' && a.p_origin==='dubai' && a.p_description==='two bags' && a.p_expected_boxes===2, JSON.stringify([r, a]))
    const taken = r.body.results?.find(x => x.result==='taken')
    ok('cargo staff pre-alert: staff see who holds a taken number', taken?.holder?.gc_code==='GC-2002' && taken.holder.name==='Sara' && !('id' in taken && taken.id), JSON.stringify(r.body.results))
    ok('cargo staff pre-alert: summary, customer and audit', JSON.stringify(r.body.summary)==='{"added":2,"exists":0,"received":0,"taken":1,"invalid":1}' && r.body.customer?.gc_code==='GC-1001' && audited('prealert_added')?.numbers===4, JSON.stringify([r.body.summary, audited('prealert_added')])) }
  for (const [label, who, data, want] of [
    ['a driver', 'driver', { gc_code:'GC-1001', tracking_numbers:'AB1234' }, 403],
    ['a missing GC code', 'warehouse_uae', { tracking_numbers:'AB1234' }, 400],
    ['an unknown customer', 'warehouse_uae', { gc_code:'GC-7777', tracking_numbers:'AB1234' }, 404],
    ['an inactive customer', 'warehouse_uae', { gc_code:'GC-3003', tracking_numbers:'AB1234' }, 409],
    ['no numbers', 'warehouse_uae', { gc_code:'GC-1001', tracking_numbers:' , \n' }, 400],
    ['51 numbers', 'warehouse_uae', { gc_code:'GC-1001', tracking_numbers:Array.from({ length:51 }, (_, i) => 'NUM' + (1000 + i)) }, 400],
    ['zero cartons', 'warehouse_uae', { gc_code:'GC-1001', tracking_numbers:'AB1234', expected_boxes:0 }, 400],
    ['an unknown origin', 'warehouse_uae', { gc_code:'GC-1001', tracking_numbers:'AB1234', origin:'mars' }, 400],
  ]) { preset(); r = await post(who, { action:'prealert_add', data }); ok(`cargo staff pre-alert refuses ${label} (${want})`, r.status===want && !fixtures.__rpc.some(x => x.name==='cargo_prealert_add'), JSON.stringify(r)) }
  preset(); fixtures.__rpcError = 'cargo_prealert_limit'
  r = await post('warehouse_uae', { action:'prealert_add', data:{ gc_code:'GC-1001', tracking_numbers:'AB1234' } })
  ok('cargo staff pre-alert: the 300 waiting limit is a clear 409', r.status===409 && r.body.code==='prealert_limit', JSON.stringify(r))
  delete fixtures.__rpcError

  // staff cancel a waiting number
  preset(); r = await post('warehouse_uae', { action:'prealert_cancel', data:{ id:PW } })
  { const w = fixtures.__writes.find(x => x.table==='cargo_prealerts' && x.op==='update')?.v
    ok('cargo staff pre-alert cancel: a waiting number is cancelled and audited', r.status===200 && r.body.cancelled===PW && w?.status==='cancelled' && typeof w.cancelled_at==='string' && audited('prealert_cancelled')?.tracking==='300544429585', JSON.stringify([r, w])) }
  preset(); r = await post('warehouse_uae', { action:'prealert_cancel', data:{ id:PC } }); ok('cargo staff pre-alert cancel: only a waiting number', r.status===409 && r.body.code==='prealert_not_waiting', JSON.stringify(r))
  preset(); r = await post('warehouse_uae', { action:'prealert_cancel', data:{ id:'x' } }); ok('cargo staff pre-alert cancel: a malformed id is refused', r.status===400, JSON.stringify(r))
  preset(); r = await post('driver', { action:'prealert_cancel', data:{ id:PW } }); ok('cargo staff pre-alert cancel is closed to drivers', r.status===403 && !fixtures.__writes.some(x => x.table==='cargo_prealerts'), JSON.stringify(r))
  fixtures.cargo_prealerts = []
}

// carton stickers: one GC sticker per carton, registered so a scan names the customer
const STICKER = /^GC-1001-[0-9A-F]{8}-C00[1-3]$/
const stickerRows = () => fixtures.__writes.filter(w => w.table==='cargo_parcels' && w.op==='insert').map(w => w.v)
const lastAudit = (action) => { const w = fixtures.__writes.filter(x => x.table==='staff_activity_log' && x.v.action===`cargo.${action}`).pop(); return w ? JSON.parse(w.v.details) : null }
reset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-1001', item_type:'ELECTRONICS', boxes:3, stickers:'1' }, [photo()])
{ const rows = stickerRows()[0] ?? [], set = r.body.sticker_set
  ok('cargo receipt with stickers makes one sticker per carton', r.status===200 && set?.stickers.length===3 && set.stickers.every(s => STICKER.test(s.code)) && set.stickers.map(s => `${s.carton}/${s.total}`).join()==='1/3,2/3,3/3', JSON.stringify(r.body))
  ok('cargo stickers of one receipt share a print batch', new Set(set?.stickers.map(s => s.code.split('-')[2])).size===1, JSON.stringify(set))
  ok('cargo stickers are registered against the line, customer and load', rows.length===3 && rows.every(x => x.kind==='sticker' && x.carrier==='GLOBALL CLOUD' && x.item_id==='new-line' && x.load_id===L1 && x.gc_code==='GC-1001' && x.directory_customer_id===C1 && x.carton_total===3 && x.read_method==='manual' && x.created_by==='warehouse_uae') && rows.map(x => x.carton_no).join()==='1,2,3' && rows.map(x => x.tracking_number).join()===set.stickers.map(s => s.code).join(), JSON.stringify(rows))
  ok('cargo sticker carries the name, route and load it is printed with', set?.gc_code==='GC-1001' && set.name==='Ahmad' && set.load_code==='54' && set.origin==='dubai' && set.mode==='land' && set.item_type==='ELECTRONICS' && Boolean(set.stickers[0].created_at), JSON.stringify(set))
  ok('cargo receipt with stickers is audited with the count', lastAudit('dubai_received')?.stickers===3 && r.body.stickers_failed===false, JSON.stringify(fixtures.__writes.filter(x => x.table==='staff_activity_log'))) }
reset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:2 })
ok('cargo receipt without stickers registers none', r.status===200 && r.body.sticker_set===null && !stickerRows().length && lastAudit('dubai_received')?.stickers===0, JSON.stringify(r.body))
reset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, customer_label:'Yasr orange erbil', item_type:'GENERAL', boxes:2, stickers:'on' })
ok('cargo stickers of a customer without a GC code start with GCN and carry the name', r.status===200 && r.body.sticker_set?.stickers.length===2 && r.body.sticker_set.stickers.every(s => /^GCN-[0-9A-F]{8}-C00[12]$/.test(s.code)) && r.body.sticker_set.name==='Yasr orange erbil' && r.body.sticker_set.gc_code===null && stickerRows()[0].every(x => x.gc_code===null && x.directory_customer_id===null), JSON.stringify(r.body))
reset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:0, pieces:5, stickers:'true' })
ok('cargo loose pieces get one sticker', r.status===200 && r.body.sticker_set?.stickers.length===1 && r.body.sticker_set.stickers[0].total===1, JSON.stringify(r.body))
reset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:301, stickers:'1' }, [photo()])
ok('cargo more than 300 stickers at once is refused before any upload', r.status===400 && !fixtures.__uploads.length && !fixtures.__rpc.length, JSON.stringify(r))
reset(); fixtures.__insertErrors = { cargo_parcels:[{ code:'23505', message:'duplicate key value violates unique constraint "cargo_parcels_tracking_unique"' }] }
r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:2, stickers:'1' })
{ const tries = stickerRows()
  ok('cargo a sticker batch id already in use is drawn again', r.status===200 && tries.length===2 && r.body.sticker_set?.stickers.map(s => s.code).join()===tries[1].map(x => x.tracking_number).join(), JSON.stringify([r.body, tries])) }
reset(); fixtures.__insertErrors = { cargo_parcels:[{ code:'42501', message:'permission denied' }] }
r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:2, stickers:'1' })
ok('cargo goods are still received when the stickers cannot be saved', r.status===200 && r.body.item?.id==='new-line' && r.body.sticker_set===null && r.body.stickers_failed===true && lastAudit('dubai_received')?.stickers===0, JSON.stringify(r.body))
fixtures.__insertErrors = null

// more stickers for a line already received
reset(); r = await post('warehouse_uae', { action:'stickers', data:{ item_id:IT1, count:2 } })
ok('cargo origin staff can print more stickers for a line', r.status===200 && r.body.sticker_set?.stickers.length===2 && r.body.sticker_set.stickers.every(s => /^GC-1001-[0-9A-F]{8}-C00[12]$/.test(s.code)) && r.body.sticker_set.load_code==='53' && stickerRows()[0]?.every(x => x.item_id===IT1 && x.load_id===L2 && x.kind==='sticker'), JSON.stringify(r))
ok('cargo printing stickers is audited', lastAudit('stickers_printed')?.count===2, JSON.stringify(fixtures.__writes))
for (const [who, item, count, status, why] of [['driver', IT1, 2, 403, 'drivers'], ['wh-china', IT1, 2, 403, 'China staff on a Dubai line'], ['warehouse_uae', IT1, 0, 400, 'zero'], ['warehouse_uae', IT1, 301, 400, 'over 300'], ['warehouse_uae', IT1, 'x', 400, 'not a number'], ['warehouse_uae', 'nope', 2, 400, 'bad line id']]) {
  reset(); r = await post(who, { action:'stickers', data:{ item_id:item, count } })
  ok(`cargo stickers refused: ${why}`, r.status===status && !stickerRows().length, JSON.stringify(r))
}
reset(); fixtures.cargo_load_items.push({ id:'99999999-9999-4999-8999-999999999999', load_id:L3, directory_customer_id:null, gc_code:null, customer_label:'Old', item_type:'SHEIN', boxes:1, pieces:0 })
r = await post('super_admin', { action:'stickers', data:{ item_id:'99999999-9999-4999-8999-999999999999', count:1 } })
ok('cargo stickers are not printed for a closed load', r.status===409 && !stickerRows().length, JSON.stringify(r))
reset(); r = await post('accountant', { action:'stickers', data:{ item_id:IT3, count:1 } })
ok('cargo rate managers can print stickers for any route', r.status===200 && r.body.sticker_set?.origin==='china', JSON.stringify(r))

// Printing never adds a carton: a new code only for a carton without one, and codes made by mistake can go.
{
  const sticker = (n, more={}) => ({ tracking_number:`GC-1001-0A1B2C3D-C${String(n).padStart(3,'0')}`, carrier:'GLOBALL CLOUD', kind:'sticker', carton_no:n, carton_total:25,
    load_id:L2, item_id:IT1, gc_code:'GC-1001', received_on:'2026-12-20', read_method:'manual', created_at:`2026-12-20T09:00:${String(n).padStart(2,'0')}Z`, ...more })
  const courier = n => ({ tracking_number:`JTE4000000000${String(n).padStart(2,'0')}`, carrier:'J&T', kind:'carrier', load_id:L2, item_id:IT1, gc_code:'GC-1001', received_on:'2026-12-01', read_method:'barcode', created_at:'2026-12-01T09:00:00Z' })
  const many = (n, make) => Array.from({ length:n }, (_, i) => make(i + 1))
  const line = (boxes, pieces, parcels, status='arrived') => { reset(); Object.assign(fixtures.cargo_load_items[0], { boxes, pieces }); fixtures.cargo_loads[1].status = status; fixtures.cargo_parcels = parcels }
  const labels = async (who='admin') => (await get(who, `view=item&id=${IT1}`)).body.labels
  const make = (who, count) => post(who, { action:'stickers', data:{ item_id:IT1, count } })
  const drop = (who, count) => post(who, { action:'remove_stickers', data:{ item_id:IT1, count } })
  const removed = () => fixtures.__writes.filter(w => w.table==='cargo_parcels' && w.op==='delete')
  const mixed = () => line(1, 24, [...many(25, courier), ...many(25, sticker)])

  for (const [why, boxes, pieces, parcels, room, extra] of [
    ['three cartons, one with a courier number', 3, 15, many(1, courier), 2, 0],
    ['five cartons without any code', 5, 0, [], 5, 0],
    ['five cartons that hold ten pieces, all with a sticker', 5, 10, many(5, sticker), 0, 0],
    ['a sticker on each carton and on each piece', 5, 10, many(15, sticker), 0, 0],
    ['25 courier parcels', 1, 24, many(25, courier), 0, 0],
    ['25 courier parcels and 25 stickers printed as name tags', 1, 24, [...many(25, courier), ...many(25, sticker)], 0, 25],
    ['loose pieces, one of three with a code', 0, 3, many(1, courier), 2, 0],
    ['nothing counted yet', 0, 0, [], 1, 0],
    ['more courier parcels than counted: nothing to remove', 0, 3, many(5, courier), 0, 0],
    ['two stickers too many of which one was scanned in Erbil', 1, 0, [courier(1), sticker(1, { erbil_scanned_at:'2026-12-21T09:00:00Z' }), sticker(2)], 0, 1],
    ['a delivered sticker stays', 1, 0, [courier(1), sticker(1, { delivered_at:'2026-12-21T09:00:00Z' })], 0, 0],
  ]) {
    line(boxes, pieces, parcels); const l = await labels()
    ok(`cargo labels of a line: ${why}`, l?.room===room && l.extra===extra, JSON.stringify(l))
  }
  { const outer = { packed_carton_id:'box-1', packed_code:'GC-1001-3A5F6D70FF01-C001', packed_count:5, packed_anchor:IT1 }
    line(0, 10, [...many(9, courier), ...many(5, n => ({ ...courier(n + 20), ...outer })), sticker(1), sticker(2)]); const l = await labels()
    ok('cargo a line with a packed carton never offers a removal', l?.extra===0 && l.room===0, JSON.stringify(l)) }

  mixed(); r = await make('admin', 25)
  ok('cargo a second print of name tags makes no carton', r.status===409 && r.body.code==='labels_full' && r.body.room===0 && !stickerRows().length && !lastAudit('stickers_printed'), JSON.stringify(r))
  line(3, 15, many(1, courier)); r = await make('warehouse_uae', 3)
  ok('cargo more stickers than cartons without a code are refused', r.status===409 && r.body.code==='labels_full' && r.body.room===2 && !stickerRows().length, JSON.stringify(r))
  line(3, 15, many(1, courier)); r = await make('warehouse_uae', 2)
  ok('cargo the cartons without a code still get one each', r.status===200 && stickerRows()[0]?.length===2, JSON.stringify(r))
  line(0, 3, many(1, courier)); r = await make('admin', 2)
  ok('cargo loose pieces without a code get one each', r.status===200 && stickerRows()[0]?.length===2, JSON.stringify(r))
  line(0, 0, []); r = await make('admin', 1)
  ok('cargo goods that were not counted yet get one sticker', r.status===200 && stickerRows()[0]?.length===1, JSON.stringify(r))

  mixed(); r = await drop('admin', 25)
  { const gone = lastAudit('stickers_removed')
    ok('cargo a manager removes the stickers printed as name tags', r.status===200 && r.body.removed===25 && removed().length===1, JSON.stringify([r, removed()]))
    ok('cargo the removed codes stay in the record of changes', gone?.count===25 && gone.load_id===L2 && gone.codes?.length===25 && gone.codes.every(c => /^GC-1001-0A1B2C3D-C0\d\d$/.test(c)), JSON.stringify(gone)) }
  line(5, 0, many(7, sticker)); r = await drop('admin', 2)
  ok('cargo only the newest stickers go', r.status===200 && r.body.removed===2 && lastAudit('stickers_removed')?.codes.sort().join()===[6, 7].map(n => sticker(n).tracking_number).join(), JSON.stringify([r, lastAudit('stickers_removed')]))
  line(1, 0, [courier(1), sticker(1, { erbil_scanned_at:'2026-12-21T09:00:00Z' }), sticker(2)]); r = await drop('admin', 1)
  ok('cargo a code already scanned in Erbil is never removed', r.status===200 && lastAudit('stickers_removed')?.codes.join()===sticker(2).tracking_number, JSON.stringify([r, lastAudit('stickers_removed')]))
  { // Someone scans the last one between the count and the removal.
    mixed(); const before = fixtures.cargo_parcels, after = before.map((p, n) => n === before.length - 1 ? { ...p, erbil_scanned_at:'2026-12-21T09:00:00Z' } : p)
    let reads = 0, last = Infinity; Object.defineProperty(fixtures, 'cargo_parcels', { configurable:true, enumerable:true, get:() => ++reads < last ? before : after })
    await drop('admin', 25); last = reads; reads = 0; fixtures.__writes.length = 0      // the last read belongs to the delete
    r = await drop('admin', 25)
    Object.defineProperty(fixtures, 'cargo_parcels', { configurable:true, enumerable:true, writable:true, value:before })
    ok('cargo a sticker scanned at the same moment stays, and the answer says how many went', r.status===200 && r.body.removed===24 && lastAudit('stickers_removed')?.count===24 && !lastAudit('stickers_removed').codes.includes(after.at(-1).tracking_number), JSON.stringify(r)) }
  for (const [why, setup, who, count, status, code] of [
    ['a number that is no longer right', mixed, 'admin', 24, 409, 'labels_changed'],
    ['nothing to remove', () => line(5, 0, many(5, sticker)), 'admin', 5, 409, 'labels_changed'],
    ['zero', mixed, 'admin', 0, 400],
    ['a driver', mixed, 'driver', 25, 403],
    ['Erbil warehouse staff', mixed, 'warehouse_erbil', 25, 403],
    ['Dubai staff after the load has left', mixed, 'warehouse_uae', 25, 403],
    ['a closed load', () => { mixed(); fixtures.cargo_loads[1].status = 'closed' }, 'admin', 25, 409],
  ]) {
    setup(); r = await drop(who, count)
    ok(`cargo removing stickers is refused: ${why}`, r.status===status && (!code || r.body.code===code) && !removed().length && !lastAudit('stickers_removed'), JSON.stringify(r))
  }
  line(1, 24, [...many(25, courier), ...many(25, sticker)], 'receiving'); r = await drop('warehouse_uae', 25)
  ok('cargo Dubai staff can remove them while the load is receiving', r.status===200 && r.body.removed===25, JSON.stringify(r))

  // The first carton already has the courier's code: its sticker repeats it.
  reset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:3, tracking_number:'JTE300000000777', read_method:'barcode', stickers:'1' }, [photo()])
  { const rows = stickerRows()[0] ?? [], set = r.body.sticker_set
    ok('cargo a parcel with a courier number gets no second code', r.status===200 && rows.length===2 && rows.map(x => `${x.carton_no}/${x.carton_total}`).join()==='2/3,3/3' && !rows.some(x => x.tracking_number.endsWith('C001')), JSON.stringify(rows))
    ok('cargo its sticker repeats the courier number', set?.stickers.map(s => `${s.carton}/${s.total}`).join()==='1/3,2/3,3/3' && set.stickers[0].code==='JTE300000000777' && set.stickers.slice(1).map(s => s.code).join()===rows.map(x => x.tracking_number).join(), JSON.stringify(set))
    ok('cargo the audit counts only the new codes', lastAudit('dubai_received')?.stickers===2, JSON.stringify(lastAudit('dubai_received'))) }
  reset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:1, tracking_number:'JTE300000000778', stickers:'1' })
  ok('cargo one parcel with a courier number prints its number and registers nothing', r.status===200 && !stickerRows().length && r.body.stickers_failed===false && r.body.sticker_set?.stickers.map(s => s.code).join()==='JTE300000000778' && lastAudit('dubai_received')?.stickers===0, JSON.stringify(r.body))
}

// A manager's correction of a delivery moves the cartons with the line.
{
  const carton = () => fixtures.__writes.filter(w => w.table==='cargo_parcels' && w.op==='update').map(w => w.v)
  const at = '2026-12-20T09:00:00Z', key = `cargo:${IT1}:delivered`
  const packed = { packed_carton_id:'box-1', packed_code:'GC-1001-3A5F6D70FF01-C001', packed_count:1, packed_anchor:IT1 }
  const given = () => { reset(); Object.assign(fixtures.cargo_load_items[0], { delivered_at:at, delivered_by:'admin' }); Object.assign(fixtures.cargo_parcels[0], { erbil_scanned_at:'2026-12-19T09:00:00Z', delivered_at:at, delivered_by:'admin' }) }
  given(); r = await post('admin', { action:'update_item', data:{ id:IT1, delivered:false } })
  ok('cargo a delivery taken back frees its cartons', r.status===200 && r.body.item?.delivered_at===null && carton().length===1 && carton()[0].delivered_at===null && carton()[0].delivered_by===null, JSON.stringify([r, carton()]))
  ok('cargo the cartons are freed before the line, so a failed save can be tried again', fixtures.__writes.filter(w => w.op==='update').map(w => w.table).join()==='cargo_parcels,cargo_load_items', JSON.stringify(fixtures.__writes))
  ok('cargo the customer no longer reads that the goods were delivered', fixtures.__writes.some(w => w.table==='customer_notifications' && w.op==='delete') && fixtures.__eqs.some(e => e.table==='customer_notifications' && e.col==='event_key' && e.val===key), JSON.stringify(fixtures.__writes))
  given(); fixtures.cargo_parcels.push({ ...fixtures.cargo_parcels[0], tracking_number:'JTE111222334', ...packed }, { ...fixtures.cargo_parcels[0], tracking_number:'JTE111222335', delivered_at:null, delivered_by:null })
  r = await post('admin', { action:'update_item', data:{ id:IT1, delivered:false } })
  ok('cargo only loose cartons that were given out are freed', r.status===200 && fixtures.__writes.find(w => w.table==='cargo_parcels').rows.map(x => x.tracking_number).join()==='JTE111222333', JSON.stringify([r, fixtures.__writes]))
  reset(); fixtures.cargo_parcels.push({ ...fixtures.cargo_parcels[0], tracking_number:'JTE111222334', ...packed }, { ...fixtures.cargo_parcels[0], tracking_number:'JTE111222335', delivered_at:at, delivered_by:'driver' })
  r = await post('admin', { action:'update_item', data:{ id:IT1, delivered:true } })
  ok('cargo a carton given out earlier keeps its own time', r.status===200 && fixtures.__writes.find(w => w.table==='cargo_parcels').rows.map(x => x.tracking_number).join()==='JTE111222333', JSON.stringify([r, fixtures.__writes]))
  reset(); r = await post('admin', { action:'update_item', data:{ id:IT1, delivered:true } })
  ok('cargo a delivery written by hand marks its cartons too', r.status===200 && carton().length===1 && carton()[0].delivered_at===r.body.item?.delivered_at && carton()[0].delivered_by==='admin' && !fixtures.__writes.some(w => w.table==='customer_notifications'), JSON.stringify([r, carton()]))
  reset(); r = await post('admin', { action:'update_item', data:{ id:IT1, notes:'x' } })
  ok('cargo other corrections leave the cartons alone', r.status===200 && !carton().length, JSON.stringify(carton()))
  given(); fixtures.__dbError = 'cargo_parcels'; r = await post('admin', { action:'update_item', data:{ id:IT1, delivered:false } }); delete fixtures.__dbError
  ok('cargo when the cartons cannot be freed the line stays delivered', r.status===500 && !fixtures.__writes.some(w => w.table==='cargo_load_items' && w.op==='update'), JSON.stringify([r, fixtures.__writes]))
}

// a printed sticker is a parcel: listed on its line, found by a scan, never received twice
const SCODE = 'GC-1001-0A1B2C3D-C002'
reset(); fixtures.cargo_parcels.push(
  { tracking_number:'GC-1001-0A1B2C3D-C001', carrier:'GLOBALL CLOUD', kind:'sticker', carton_no:1, carton_total:2, load_id:L2, item_id:IT1, gc_code:'GC-1001', received_on:'2026-12-02', read_method:'manual', created_at:'2026-12-02T09:00:00Z' },
  { tracking_number:SCODE, carrier:'GLOBALL CLOUD', kind:'sticker', carton_no:2, carton_total:2, load_id:L2, item_id:IT1, gc_code:'GC-1001', received_on:'2026-12-02', read_method:'manual', created_at:'2026-12-02T09:00:00Z' })
r = await get('warehouse_uae', `view=item&id=${IT1}`)
ok('cargo line detail keeps courier parcels and stickers apart', r.status===200 && r.body.parcels.length===1 && r.body.parcels[0].tracking_number==='JTE111222333' && r.body.sticker_set?.stickers.map(s => `${s.code}:${s.carton}/${s.total}`).join()===`GC-1001-0A1B2C3D-C001:1/2,${SCODE}:2/2` && r.body.sticker_set.name==='Ahmad' && r.body.sticker_set.load_code==='53', JSON.stringify(r.body))
reset(); r = await get('warehouse_uae', `view=item&id=${IT2}`)
ok('cargo line without stickers has no sticker set', r.status===200 && r.body.sticker_set===null && Array.isArray(r.body.parcels), JSON.stringify(r.body))
reset(); fixtures.cargo_parcels.push({ tracking_number:SCODE, carrier:'GLOBALL CLOUD', kind:'sticker', carton_no:2, carton_total:2, load_id:L2, item_id:IT1, gc_code:'GC-1001', received_on:'2026-12-02', read_method:'manual', created_at:'2026-12-02T09:00:00Z' })
r = await get('warehouse_uae', `view=parcel&tracking=${SCODE.toLowerCase()}`)
ok('cargo a scanned sticker names its customer, load and carton', r.status===200 && r.body.parcel?.kind==='sticker' && r.body.parcel.carton_no===2 && r.body.parcel.carton_total===2 && r.body.parcel.gc_code==='GC-1001' && r.body.parcel.load_code==='53', JSON.stringify(r))
r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:1, tracking_number:SCODE }, [photo()])
ok('cargo a carton with a printed sticker cannot be received again', r.status===409 && r.body.code==='duplicate_parcel' && r.body.parcel?.kind==='sticker' && r.body.parcel.carton_no===2 && !fixtures.__uploads.length, JSON.stringify(r))
r = await get('warehouse_uae', 'view=parcel&tracking=JTE111222333')
ok('cargo a courier parcel is reported as a courier parcel', r.body.parcel?.kind==='carrier' && r.body.parcel.carton_no===null, JSON.stringify(r))

// CBM billing for sea loads
reset(); r = await get('finance', `view=load&id=${L4}`)
ok('cargo sea load profit is CBM × carrier price per CBM', r.status===200 && r.body.summary.total.billing_unit==='cbm' && r.body.summary.total.cbm===2 && r.body.summary.total.amount_usd===360 && r.body.summary.total.carrier_cost_usd===240 && r.body.summary.total.profit_usd===120, JSON.stringify(r.body.summary))
ok('cargo sea load lines carry CBM and unit', r.body.items[0]?.cbm===2 && r.body.items[0].billing_unit==='cbm', JSON.stringify(r.body.items))
r = await get('accountant', `view=item&id=${IT3}`)
ok('cargo sea line WhatsApp text prices per CBM', r.body.whatsapp_text.includes('2 CBM × 180$ = 360$') && r.body.whatsapp_text.includes('قەبارە'), r.body.whatsapp_text)
reset(); r = await multipart('warehouse_erbil', { action:'erbil_arrive', item_id:IT3, cbm:'2.4' }, [photo()])
{ const a = fixtures.__rpc.find(x => x.name==='cargo_erbil_arrival_v2')?.args
  const n = fixtures.__writes.find(w => w.table==='customer_notifications')?.v
  ok('cargo erbil arrival of a sea line records the CBM', r.status===200 && a?.p_cbm===2.4 && a.p_weight_kg===null, JSON.stringify([r, a]))
  ok('cargo erbil arrival of a sea line notifies CBM and amount', /2\.4 CBM/.test(n?.body) && /432\$/.test(n?.body), JSON.stringify(n)) }
reset(); r = await post('warehouse_erbil', { action:'update_item', data:{ id:IT3, cbm:'2.125' } })
ok('cargo Erbil staff can correct the CBM', r.status===200 && fixtures.__writes.find(w => w.table==='cargo_load_items' && w.op==='update')?.v.cbm===2.125, JSON.stringify(fixtures.__writes))
reset(); r = await post('driver', { action:'update_item', data:{ id:IT3, cbm:1 } }); ok('cargo drivers cannot change the CBM', r.status===403, JSON.stringify(r))
reset(); r = await post('wh-china', { action:'update_item', data:{ id:IT1, boxes:9 } }); ok('cargo China staff cannot edit a Dubai line', r.status===403, JSON.stringify(r))
reset(); r = await post('wh-china', { action:'update_item', data:{ id:IT3, boxes:9 } }); ok('cargo China staff can edit their own line', r.status===200, JSON.stringify(r))

// price lists per route
reset(); r = await get('warehouse_uae', 'view=rates&origin=china&mode=sea'); ok('cargo price list per route', r.status===200 && r.body.billing_unit==='cbm' && r.body.types.map(t=>t.item_type).join()==='GENERAL', JSON.stringify(r.body))
r = await get('accountant', 'view=rates&origin=dubai&mode=air'); ok('cargo customer prices per route', r.body.types[0]?.sell_usd_per_kg===4 && r.body.customer_rates.length===1 && r.body.customer_rates[0].sell_usd_per_kg===3.5, JSON.stringify(r.body))
r = await get('accountant', 'view=rates&origin=usa&mode=sea'); ok('cargo price list of a route that does not exist -> 400', r.status===400, JSON.stringify(r))
reset(); r = await post('accountant', { action:'save_rate', data:{ origin:'china', mode:'air', item_type:'general', sell_usd_per_kg:9, carrier_usd_per_kg:7 } })
{ const w = fixtures.__writes.find(x => x.table==='cargo_rate_card' && x.op==='upsert')?.v
  ok('cargo price is saved for its route', r.status===200 && w?.origin==='china' && w.mode==='air' && w.item_type==='GENERAL' && w.sell_usd_per_kg===9 && r.body.origin==='china', JSON.stringify([r, w])) }
reset(); r = await post('accountant', { action:'save_customer_rate', data:{ origin:'dubai', mode:'air', gc_code:'GC-1001', item_type:'SHEIN', sell_usd_per_kg:3.25 } })
ok('cargo customer price is saved for its route', fixtures.__writes.some(w => w.table==='cargo_customer_rates' && w.op==='upsert' && w.v.mode==='air' && w.v.origin==='dubai'), JSON.stringify(fixtures.__writes))
reset(); r = await multipart('warehouse_uae', { action:'receive', load_id:L1, gc_code:'GC-1001', item_type:'SHEIN', boxes:1 })
ok('cargo a Dubai land receipt uses the land customer price, not the air one', fixtures.__rpc.find(x => x.name==='cargo_receive_line_v2')?.args.p_rate_usd_per_kg===1.25, JSON.stringify(fixtures.__rpc))

// Origin scans stay distinct while the outer sticker is the physical unit.
{
  reset()
  const who = 'warehouse_uae', code = 'GC-1001-0A1B2C3D4E5F-C001'
  const keys = Array.from({length:7}, (_,i) => 'JTE300000000' + (10+i))
  const origin = fixtures.cargo_load_items[0]
  Object.assign(origin, { load_id:L1, boxes:7, erbil_arrived_at:null, delivered_at:null })
  fixtures.cargo_parcels = keys.map(tracking_number => ({ tracking_number, item_id:IT1, load_id:L1,
    directory_customer_id:C1, gc_code:'GC-1001', kind:'carrier', erbil_scanned_at:null, delivered_at:null }))
  const b = { id:barcodeId, request_id:L3, load_id:L1, item_id:IT1, item_ids:[IT1], code, sealed_by:'private',
    member_ids:['hidden'], gc_code:'GC-1001', directory_customer_id:C1, tracking_numbers:keys, parcel_count:7,
    sealed_at:'2026-12-19T12:00:00Z', reopened_at:null }
  fixtures.cargo_packed_cartons = []
  const seal = {action:'seal_carton', item_id:IT1, load_id:L1, customer_id:C1, gc_code:'gc-1001', request_id:L3, trackings:keys}
  const reopen = {action:'reopen_carton', load_id:L1, carton_id:barcodeId, code }
  const view = 'view=packing&id=' + IT1
  for (const role of ['wh-china','warehouse_erbil','driver','finance']) {
    const [v,s,o] = await Promise.all([get(role,view),post(role,seal),post(role,reopen)])
    ok('origin packing excludes '+role,[v,s,o].every(res=>res.status===403) && !fixtures.__rpc.length)
  }
  const stray = {...fixtures.cargo_parcels[0],tracking_number:'OTHER'}
  fixtures.cargo_parcels.push({...stray,load_id:L4},{...stray,gc_code:'GC-1002'}, {...stray,directory_customer_id:L4},
    {...stray,kind:'sticker'}, {...stray,delivered_at:'2026-12-10'}, {...stray,packed_carton_id:barcodeId,packed_code:code,packed_anchor:IT1})
  r=await get(who,view)
  ok('packing offers only same load, GC, customer id and eligible courier labels', r.status===200 && r.body.editable && r.body.verified &&
    r.body.available.length===7 && !JSON.stringify(r.body).includes('OTHER') && !r.body.customer.whatsapp_phone,JSON.stringify(r))
  fixtures.cargo_parcels.length=7
  for (const trackings of [[], [keys[0],keys[0].toLowerCase()], [''], [null], [...keys,'#'], Array(5001).fill(keys[0])]) {
    r=await post(who,{...seal,trackings})
    ok('invalid, duplicate or oversized packing rejected before RPC ('+trackings.length+')',r.status===400&&!fixtures.__rpc.length,JSON.stringify(r))
  }
  for (const [why,msg] of [['cargo_pack_invalid','pack_invalid'],['cargo_pack_customer','pack_customer'],['cargo_pack_changed','pack_changed'],
    ['cargo_pack_blocked','pack_blocked'],['cargo_pack_departed','pack_departed'],['cargo_packed_member','packed_member'],
    ['cargo_packed_not_received','outer_required'],['cargo_pack_retired','pack_retired']]) {
    fixtures.__rpcError = why
    r=await post(who,seal)
    ok('packing returns actionable conflict for '+why,r.status===(msg==='pack_invalid'?400:409) && r.body.code===msg && !fixtures.__writes.length,JSON.stringify(r))
  }
  delete fixtures.__rpcError
  let created=true
  fixtures.__rpcResults.cargo_seal_carton_v1=()=>({created,carton:b})
  r=await post(who,seal)
  const args=fixtures.__rpc.at(-1).args
  ok('seal binds the seven waybills to the actor, request, line, customer and load',r.status===200 && r.body.created &&
    r.body.carton.code===code && r.body.carton.trackings.length===7 && !r.body.carton.sealed_by && !r.body.carton.member_ids &&
    args.p_item_id===IT1 && args.p_gc==='GC-1001' && args.p_customer_id===C1 && args.p_load_id===L1 &&
    args.p_request===L3 && args.p_actor && args.p_trackings.join()===keys.join(),JSON.stringify(r))
  created=false
  const writes=fixtures.__writes.length
  r=await post(who,seal)
  ok('a repeated seal does not double-log or replace the label', r.status===200 && !r.body.created &&
    r.body.carton.code===code && writes===1 && fixtures.__writes.length===writes)
  fixtures.__rpcResults.cargo_seal_carton_v1=()=>({created,carton:{...b,tracking_numbers:[...keys.slice(1),keys[1]]}})
  r=await post(who,seal)
  ok('inconsistent server response cannot cause an incorrect print', r.status===409 && !r.body.carton)
  fixtures.cargo_packed_cartons.push(b)
  for (const p of fixtures.cargo_parcels) Object.assign(p,{packed_carton_id:b.id,packed_code:b.code,packed_count:7,packed_anchor:IT1})
  r=await get(who,view)
  ok('reprint offers one saved label with all seven numbers and no staff or request metadata',
    r.body.available.length===0 && r.body.cartons.length===1 && r.body.cartons[0].trackings.length===7 && !r.body.cartons[0].request_id && !r.body.cartons[0].sealed_by)
  r=await get(who,'view=item&id='+IT1)
  ok('line preserves editable quantities, presents one box and expects only its outer code',r.status===200 && r.body.item.declared_boxes===7 &&
    r.body.item.boxes===1 && r.body.cartons.expected===1 && r.body.cartons.not_scanned[0]?.code===code && r.body.parcels.length===7 && !r.body.sticker_set,JSON.stringify(r))
  r=await get(who,'view=parcel&tracking='+code)
  ok('origin scanner recognises the outer label as an existing packing',r.status===200 && r.body.parcel?.kind==='packed' && r.body.parcel?.parcel_count===7,JSON.stringify(r))
  r=await get('warehouse_erbil','view=delivery&tracking='+code)
  ok('outer code also looks up the matching delivery lines',r.status===200 && r.body.scanned.item_ids.join()===IT1 && r.body.scanned.parcel_count===7,JSON.stringify(r))
  origin.erbil_arrived_at='2026-12-19T14:00:00Z'
  // A second, independent load for this customer has already cleared.
  fixtures.cargo_loads.find(l=>l.id===L4).status='arrived'
  fixtures.gc_erbil_handover_batches_v1=[
    {load_id:L1,item_id:IT1,items:[IT1],stage:'incomplete'},
    {load_id:L4,item_id:IT3,items:[IT3],stage:'ready'}
  ]
  r=await get('warehouse_erbil','view=delivery&tracking='+code)
  ok('a weighed packed line stays in waiting until receipt of its physical carton',r.body.ready.length===1 && r.body.ready[0].id===IT3 &&
    r.body.waiting[0].id===IT1 && r.body.waiting[0].packed_parcels===7 && r.body.waiting[0].boxes===1,JSON.stringify(r))
  r=await post('admin',{action:'mark_delivered',item_ids:[IT1]})
  ok('unreceived carton cannot leave via a manager correction',r.status===409 && r.body.code==='outer_required' && !origin.delivered_at)
  origin.erbil_arrived_at=null
  fixtures.__rpcResults.cargo_reopen_carton_v1=()=>({reopened:true,parcel_count:7})
  r=await post(who,reopen)
  ok('reopen binds the physical code to the origin load and carton',r.status===200 && r.body.reopened &&
    fixtures.__rpc.at(-1).args.p_carton_id===barcodeId && fixtures.__rpc.at(-1).args.p_code===code)
  b.reopened_at='2026-12-19T12:01:00Z'
  r=await get(who,'view=parcel&tracking='+code)
  ok('an invalidated label cannot be checked in as a new waybill',r.status===409 && r.body.code==='pack_retired')
  b.reopened_at=null
  const trip=fixtures.cargo_loads[0]
  trip.status='shipped'
  r=await get(who,view)
  ok('a dispatched load still allows reprinting, with packing disabled',r.status===200 && !r.body.editable && r.body.cartons.length===1)
  const scan=tracking=>post('warehouse_erbil',{action:'erbil_scan',tracking,load_id:L1})
  fixtures.__rpcResults.cargo_erbil_scan_v2=()=>({outer_required:true,outer_code:code})
  r=await scan(keys[0])
  ok('an inner scan tells Erbil which outer label to find',r.status===409 && r.body.code==='outer_required' && r.body.outer_code===code)
  const at='2026-12-19T13:00:00Z'
  for (const p of fixtures.cargo_parcels) p.erbil_scanned_at=at
  fixtures.__rpcResults.cargo_erbil_scan_v2=()=>({tracking_number:code,kind:'packed',parcel_id:b.id,item:origin,load:trip,first_scan:true,
    erbil_scanned_at:at,packed:{parcel_count:7,item_ids:[IT1]},cartons:lastModule.cartonProgress(origin,fixtures.cargo_parcels),
    load_cartons:{lines:1,lines_complete:1,lines_unknown:0,expected:1,in_erbil:1,missing:0}})
  r=await scan(code)
  ok('Erbil gets one scan and seven received parcels with no internal ids',r.status===200 && r.body.scan.kind==='packed' &&
    r.body.scan.parcel_count===7 && !r.body.scan.item_ids && r.body.load_cartons.in_erbil===1 && r.body.cartons.complete,JSON.stringify(r))
  origin.erbil_arrived_at=at
  trip.status='arrived'
  fixtures.gc_erbil_handover_batches_v1[0].stage='ready'
  r=await get('warehouse_erbil','view=delivery&tracking='+code)
  ok('all seven received in one carton become ready for one handover',r.status===200 && r.body.ready[0]?.boxes===1 &&
    r.body.ready[0]?.cartons_in_erbil===1 && r.body.ready[0]?.packed_parcels===7,JSON.stringify(r))
  delete fixtures.cargo_packed_cartons
  reset()
}

// Tracking on the receiving floor is scoped to one load and owner. A read
// (including a page refresh) must not call the scanner, signer or notifier.
{
  reset()
  fixtures.__signed=[]
  const role='warehouse_erbil', tracking='JTE300000000012', seen=[]
  const owner={gc_code:'GC-340',customer_label:'Test',item_type:'SHEIN',origin:'dubai',load_code:'54',booked:true}
  const row={code:'4900001234567',kind:'carrier',item_type:'Shoes',outer_code:null,path:'private'}
  const base={...owner,tracking,item_id:IT1,load_id:L2,kind:'carrier',received_at:'2027-01-01T10:10:30Z',
    outer_code:null,checked_at:'2027-01-01T10:11:00Z',status:'arrived',scope:'customer',total:20,scanned:19,
    unknown:0,unlabelled:0,missing:1,matches:1,find:'',skip:0,rows:[row],whatsapp_phone:'private'}
  let report=base
  const progress=(extra={},who=role)=>post(who,{action:'erbil_tracking',tracking,p_actor:C1,...extra})
  const identify=()=>post(role,{action:'erbil_owner',tracking})
  fixtures.__rpcResults.gc_erbil_tracking_v1=a=>{seen.push(a);return report}
  fixtures.__rpcResults.cargo_waybill_owner_v1=()=>({...owner,tracking})
  for (const who of ['warehouse_uae','wh-china','driver','accountant'])
    ok('no Erbil tracking list for '+who,(await progress({},who)).status===403)
  for (const patch of [{tracking:'GC-340'},{tracking:123456},{tracking:'USER\nX'},{skip:1},{skip:-25},{skip:1.3},
    {load_id:L1},{item_id:IT1},{find:'X'.repeat(61)},{find:'%_'},{find:'A\nB'}])
    ok('bad Erbil tracking query refused',(await progress(patch)).status===400)
  ok('refused Erbil tracking reads do not query labels',seen.length===0)
  const first=await progress({tracking:' jte٣٠٠٠٠٠٠٠٠٠١٢ ',load_id:L2,item_id:IT1})
  ok('tracking query uses the authenticated actor and keeps only the matching outstanding label',
     first.status===200 && seen.length===1 && seen[0].p_actor===role && seen[0].p_tracking===tracking &&
     first.body.progress?.rows[0]?.code===row.code && !JSON.stringify(first.body).includes('private'),JSON.stringify(first))
  const who=await identify()
  ok('owner lookup includes remaining waybills for the same booking without private paths',
      who.status===200 && who.body.owner?.gc_code===owner.gc_code && who.body.progress?.scanned===19 &&
      !JSON.stringify(who.body).includes('private'),JSON.stringify(who))
  report={...base,find:'1234'}
  ok('Eastern digits normalized for remaining-code searches',(await progress({find:'١٢٣٤'})).status===200 && seen.at(-1).p_find==='1234')
  report=base
  ok('no cross-load or cross-item refresh',(await progress({item_id:IT1,load_id:L1})).status===409 &&
    (await progress({item_id:IT2,load_id:L2})).status===409)
  report={...base,gc_code:'GC-34'}
  ok('owner cannot be combined with stale list',(await identify()).status===409)
  for (const patch of [{tracking:'WRONG'},{missing:0},{scanned:21},{unknown:-1},{matches:0},{skip:1},
    {received_at:'never'},{rows:[]},{rows:[{...row,code:tracking}]},{rows:[{...row,outer_code:'XYZ'}]},
    {rows:[row,row],missing:2,matches:2,scanned:18}]) {
    report={...base,...patch}
    const broken=await progress()
    ok('no false success on incomplete tracking data',broken.status>=400 && !broken.body.progress,JSON.stringify(broken))
  }
  report=null
  ok('no guessed customer when an origin reference conflicts',(await progress()).status===409)
  ok('Erbil tracking lookups cannot receive, sign photos or notify',
    !fixtures.__rpc.some(x=>x.name==='cargo_erbil_scan_v2') && !fixtures.__signed?.length &&
    !fixtures.__writes.some(w=>w.table==='customer_notifications'))
  reset()
}

// A search reads a list. Only the separate line scan can receive a unit.
{
  reset()
  const who='warehouse_erbil',version='7'.repeat(64),tracking='JTE111222333', seen=[]
  const board={action:'receipt_manifest',load_id:L2,tab:'find',find:tracking,p_actor:C1}
  const scan={action:'erbil_scan_line',load_id:L2,item_id:IT1,tracking,version}
  fixtures.__rpcResults.gc_receipt_manifest_v1=a=>{
    seen.push(a)
    return {load_id:a.p_load,item_id:a.p_item,tab:a.p_tab,skip:a.p_skip,total:1,issues:1,unknown:0,
      expected:3,registered:1,unlabelled:2,scanned:0,units:{carriers:1,cartons:0,stickers:0,inside:0},
      rows:[{item_id:IT1,tracking,version}]}
  }
  fixtures.__rpcResults.gc_scan_receipt_line_v1=a=>{
    seen.push(a)
    return fixtures.__rpcResults.cargo_erbil_scan_v2({p_expected_load:a.p_load,p_tracking:a.p_tracking})
  }
  let r=await post('warehouse_uae',board)
  ok('origin staff cannot inspect the Erbil manifest',r.status===403)
  r=await post('driver',scan)
  ok('driver cannot choose an Erbil line',r.status===403)
  for(const patch of [{skip:-1},{skip:1.2},{find:''},{tab:'other'},{tab:'missing'},{find:'X'.repeat(101)}]){
    r=await post(who,{...board,...patch})
    ok('reject malformed receipt search',r.status===400)
  }
  for(const patch of [{version:'bad'},{item_id:null},{load_id:null},{confirmed_load_id:L1,confirmed_parcel_id:C1},{action:'erbil_scan'}]){
    r=await post(who,{...scan,...patch})
    ok('no ambiguous receipt or silent downgrade',r.status===400)
  }
  ok('rejections do not call the database',!seen.length)
  r=await post(who,board)
  ok('staff receipt query is read-only and uses server identity',r.status===200&&seen.length===1&&seen[0].p_actor!==C1&&seen[0].p_find===tracking&&
    !fixtures.cargo_parcels[0].erbil_scanned_at&&r.body.board.rows[0].tracking===tracking,JSON.stringify(r))
  r=await post(who,scan)
  ok('line check binds the selected load, item, snapshot and barcode',r.status===200&&seen[1].p_load===L2&&seen[1].p_item===IT1&&
    seen[1].p_actor===seen[0].p_actor&&seen[1].p_version===version&&r.body.scan.first_scan&&r.body.item.id===IT1,JSON.stringify(r))
  fixtures.__rpcResults.gc_scan_receipt_line_v1=()=>{throw new Error('gc_wrong_receipt_line')}
  r=await post(who,scan)
  ok('wrong customer gets a hard stop without exposing the other customer',r.status===409&&r.body.code==='wrong_receipt_line'&&!r.body.item)
  reset()
}

// Erbil check-in: scan each carton, n of N per line, the last carton tells the customer
const STK1 = 'GC-1001-0A1B2C3D-C001', STK2 = 'GC-1001-0A1B2C3D-C002'
const addStickers = () => fixtures.cargo_parcels.push(
  { tracking_number:STK1, carrier:'GLOBALL CLOUD', kind:'sticker', carton_no:1, carton_total:2, load_id:L2, item_id:IT1, gc_code:'GC-1001', received_on:'2026-12-02', read_method:'manual', created_at:'2026-12-02T09:00:00Z' },
  { tracking_number:STK2, carrier:'GLOBALL CLOUD', kind:'sticker', carton_no:2, carton_total:2, load_id:L2, item_id:IT1, gc_code:'GC-1001', received_on:'2026-12-02', read_method:'manual', created_at:'2026-12-02T09:00:00Z' })
for (const who of ['warehouse_uae', 'driver', 'finance', 'wh-china']) {
  reset(); addStickers(); r = await post(who, { action:'erbil_scan', data:{ tracking:STK1 } })
  ok(`cargo erbil scan by ${who} is refused`, r.status===403 && !fixtures.__rpc.length, JSON.stringify(r))
}
{
  const scan = (data={}) => post('warehouse_erbil', {action:'erbil_scan',data:{tracking:STK1,load_id:L1,...data}})
  reset(); addStickers()
  const readTables = []
  fixtures.__waitRead = async table => { readTables.push(table) }
  try { r = await scan() } finally { delete fixtures.__waitRead }
  ok('different load requests a decision with no mutation or customer details',
    r.status===409 && r.body.code==='load_confirmation_required' && r.body.tracking_number===STK1 &&
    r.body.expected_load?.id===L1 && r.body.actual_load?.id===L2 && r.body.parcel_id===barcodeId &&
    !r.body.item && !r.body.scan && !r.body.actual_load?.fx_iqd_per_usd && !fixtures.__writes.length &&
    fixtures.cargo_parcels.every(p=>!p.erbil_scanned_at), JSON.stringify(r))
  ok('no separate unguarded database scan or read',
    fixtures.__rpc.length===1 && fixtures.__rpc[0].name==='cargo_erbil_scan_v2' && fixtures.__rpc[0].args.p_expected_load===L1 &&
    !readTables.some(t=>t.startsWith('cargo_')),JSON.stringify(readTables))
  const approved = {confirmed_load_id:r.body.actual_load?.id,confirmed_parcel_id:r.body.parcel_id}
  r = await scan(approved)
  ok('approval receives only on the actual load and audits the selection',
    r.status===200 && r.body.other_load && r.body.confirmed_other_load && r.body.load.id===L2 &&
    r.body.load_cartons.receipt_status==='partial' && !r.body.scan.load_arrived && r.body.cartons.in_erbil===1 &&
    r.body.load_cartons.expected===4 && r.body.cartons.not_scanned.length===2 &&
    lastAudit('erbil_scanned')?.selected_load_id===L1 && lastAudit('erbil_scanned')?.confirmed_load_id===L2 &&
    fixtures.__rpc.at(-1).args.p_confirmed_parcel===barcodeId,JSON.stringify(r))
  r = await scan(approved)
  ok('lost response after approval cannot increment twice', r.status===200 && !r.body.scan.first_scan && r.body.cartons.in_erbil===1 &&
    fixtures.__writes.filter(w=>w.table==='staff_activity_log').length===1,JSON.stringify(r))
  for (const bad of [{load_id:'oops'},{load_id:''},{confirmed_load_id:L2},{confirmed_parcel_id:barcodeId},
    {...approved,load_id:null},{...approved,confirmed_load_id:L1}]) {
    reset();addStickers();r=await scan(bad)
    ok('invalid selection or incomplete approval cannot become a free scan',r.status===400 && !fixtures.__rpc.length,JSON.stringify(r))
  }
  for (const code of ['PGRST202','42883','42501']) {
    reset();addStickers()
    fixtures.__rpcErrors={cargo_erbil_scan_v2:{code,message:'missing function'}}
    try { r=await scan() } finally {delete fixtures.__rpcErrors}
    ok('unavailable guarded RPC never falls back to a write for '+code,
      r.status===500 && fixtures.__rpc.length===1 && !fixtures.__writes.length,JSON.stringify(r))
  }
  for (const reason of ['bad totals','missing list','wrong load','wrong parcel']) {
    reset();addStickers()
    const perform=fixtures.__rpcResults.cargo_erbil_scan_v2
    fixtures.__rpcResults.cargo_erbil_scan_v2=args=>{
      const res=perform(args)
      if(reason==='bad totals') res.cartons.complete=true
      if(reason==='missing list') res.cartons.not_scanned=[]
      if(reason==='wrong load') res.load={...res.load,id:L3}
      if(reason==='wrong parcel') res.parcel_id=L4
      return res
    }
    r=await scan(approved)
    ok('invalid response cannot announce completion or retry a scan: '+reason,
      r.status===500 && !fixtures.__writes.length && fixtures.__rpc.length===1,JSON.stringify(r))
  }
  reset();addStickers()
  fixtures.__rpcError='cargo_confirmation_changed'
  try { r=await scan(approved) } finally { delete fixtures.__rpcError }
  ok('stale confirmation requires a fresh decision',r.status===409 && r.body.code==='load_confirmation_changed' && !fixtures.__writes.length,JSON.stringify(r))
  reset();addStickers()
  fixtures.cargo_load_items[0].boxes=1
  r=await scan({load_id:L2})
  ok('additional registered stickers cannot prematurely finish at the smaller box count',
    r.status===200 && r.body.cartons.expected===3 && r.body.cartons.missing===2 && !r.body.cartons.complete &&
    !fixtures.__writes.some(w=>w.table==='customer_notifications'),JSON.stringify(r))
  const totals = fixtures.gc_erbil_load_totals[0]
  for(const [scanned,complete,unknown,want] of [[0,0,0,'pending'],[98,1,0,'partial'],[100,1,1,'partial'],[100,2,0,'complete']]) {
    Object.assign(totals,{cartons_expected:100,cartons_in_erbil:scanned,carton_lines_complete:complete,carton_lines_unknown:unknown})
    r=await get('warehouse_erbil','view=loads')
    const load=r.body.loads.find(l=>l.id===L2)
    ok('transport arrival is independent of receipt '+want+' '+scanned+'/'+unknown,
      load.status==='arrived' && load.receipt_status===want && load.cartons_missing===100-scanned && load.carton_lines_unknown===unknown,JSON.stringify(load))
  }
}
{
  const who = 'warehouse_erbil', codes = [STK1,STK2,'JTE111222333']
  const batch = (patch={},role=who) => post(role,{action:'erbil_scan_batch',data:{scope:'load',load_id:L2,codes,...patch}})
  reset(); addStickers()
  for (const role of ['driver','warehouse_uae','wh-china','finance']) {
    const res = await batch({},role)
    ok('batch enforces Erbil role for '+role,res.status===403 && !fixtures.__rpc.length)
  }
  for (const patch of [{codes:[]},{codes:[STK1]},{codes:[STK1,STK1]},{codes:[STK1,'bad label']},
      {codes:Array.from({length:7},(_,i)=>STK1+i)}, {codes:[STK1,null]}, {scope:'line'}, {scope:'any'},
      {scope:'all'}, {load_id:null}, {item_id:IT1}, {confirmed_load_id:L1,confirmed_parcel_id:C1},
      {scope:'line',item_id:IT1,version:'invalid'}]) {
    const res = await batch(patch)
    ok('invalid receipt group rejected before the first write '+JSON.stringify(patch),res.status===400 && !fixtures.__rpc.length)
  }
  let res = await batch()
  ok('one guarded transaction per carton in order with correct running totals',res.status===200 &&
    res.body.results?.length===3 && res.body.results.every(({code,receipt},i)=>code===codes[i] &&
      receipt.scan.first_scan && receipt.cartons.in_erbil===i+1 && receipt.load.id===L2) &&
    fixtures.__rpc.length===3 && fixtures.__rpc.every(({name,args},i)=>name==='cargo_erbil_scan_v2' &&
      args.p_tracking===codes[i] && args.p_expected_load===L2 && args.p_actor===who && !args.p_confirmed_load), JSON.stringify(res.body))
  res = await batch()
  ok('a lost batch reply cannot duplicate counts, audit entries or customer notices',res.status===200 &&
    res.body.results.every(({receipt})=>!receipt.scan.first_scan && receipt.cartons.in_erbil===3) &&
    fixtures.__writes.filter(w=>w.table==='staff_activity_log').length===3 &&
    fixtures.__writes.filter(w=>w.table==='customer_notifications').length===1)
  reset(); addStickers()
  fixtures.cargo_parcels.find(p=>p.tracking_number===STK2).load_id=L1
  res = await batch()
  const stop = res.body.results?.[1]
  ok('another load stops this group before any later carton, preserving the exact decision',res.status===200 &&
    res.body.results?.length===2 && res.body.results[0].receipt.scan.first_scan &&
    stop?.status===409 && stop.code===STK2 && stop.error.code==='load_confirmation_required' &&
    stop.error.expected_load.id===L2 && stop.error.actual_load.id===L1 && stop.error.parcel_id===barcodeId &&
    fixtures.__rpc.length===2 && fixtures.cargo_parcels.filter(p=>p.erbil_scanned_at).length===1, JSON.stringify(res.body))
  reset(); addStickers()
  const version = '7'.repeat(64)
  fixtures.__rpcResults.gc_scan_receipt_line_v1=a=>{
    if (a.p_tracking===STK2) throw new Error('gc_wrong_receipt_line')
    return fixtures.__rpcResults.cargo_erbil_scan_v2({p_expected_load:a.p_load,p_tracking:a.p_tracking})
  }
  res = await batch({scope:'line',item_id:IT1,version})
  ok('every selected-line transaction keeps its actor, load, line and version, with no fallback',res.status===200 &&
    res.body.results?.length===2 && res.body.results[1].error.code==='wrong_receipt_line' &&
    fixtures.__rpc.length===2 && fixtures.__rpc.every(({name,args})=>name==='gc_scan_receipt_line_v1' &&
      args.p_actor===who && args.p_load===L2 && args.p_item===IT1 && args.p_version===version))
  reset(); addStickers()
  res = await batch({scope:'all',load_id:null})
  ok('explicit all-load scans retain the original unrestricted selection',res.status===200 &&
    res.body.results?.length===3 && fixtures.__rpc.every(({args})=>args.p_expected_load===null))
}
reset(); addStickers(); r = await post('warehouse_erbil', { action:'erbil_scan', data:{ tracking:STK1.toLowerCase(), load_id:L2 } })
ok('an individual receipt advertises the supported queue size',r.body.receipt_batch===6)
{ const a = fixtures.__rpc.find(x => x.name==='cargo_erbil_scan_v2')?.args
  ok('cargo erbil scan sends the cleaned code and who scanned', r.status===200 && a?.p_tracking===STK1 && a.p_actor==='warehouse_erbil', JSON.stringify([r, a]))
  ok('cargo erbil scan shows n of N cartons and which are not scanned', r.body.cartons?.expected===3 && r.body.cartons.in_erbil===1 && r.body.cartons.missing===2 && r.body.cartons.registered===3 && r.body.cartons.complete===false
    && r.body.cartons.not_scanned.map(x => x.code).sort().join()===['JTE111222333', STK2].sort().join() && r.body.scan.first_scan===true && r.body.scan.carton_no===1, JSON.stringify(r.body))
  ok('cargo erbil scan reports the load progress and the line', r.body.load_cartons?.expected===4 && r.body.load_cartons.in_erbil===1 && r.body.item?.gc_code==='GC-1001' && r.body.other_load===false && r.body.weigh_needed===false, JSON.stringify(r.body))
  ok('cargo erbil scan of field staff carries no money', !('amount_usd' in r.body.item) && !('rate_usd_per_kg' in r.body.item), JSON.stringify(r.body.item))
  ok('cargo first scan of a carton is audited, no notification before the last carton', lastAudit('erbil_scanned')?.in_erbil===1 && !fixtures.__writes.some(w => w.table==='customer_notifications'), JSON.stringify(fixtures.__writes)) }
reset(); addStickers(); fixtures.cargo_load_items[0].weight_kg = null
r = await post('warehouse_erbil', { action:'erbil_scan', data:{ tracking:STK1, load_id:L2 } })
ok('cargo a line with photos but no weight still needs weighing', r.status===200 && r.body.item.erbil_arrived_at && r.body.weigh_needed===true, JSON.stringify(r.body))
reset(); addStickers(); await post('warehouse_erbil', { action:'erbil_scan', data:{ tracking:STK1, load_id:L2 } })
r = await post('warehouse_erbil', { action:'erbil_scan', data:{ tracking:STK1 } })
ok('cargo scanning the same carton twice changes nothing', r.status===200 && r.body.scan.first_scan===false && r.body.cartons.in_erbil===1 && fixtures.__writes.filter(w => w.table==='staff_activity_log').length===1, JSON.stringify(r.body))
r = await post('warehouse_erbil', { action:'erbil_scan', data:{ tracking:STK2 } })
r = await post('wh-erbil', { action:'erbil_scan', data:{ tracking:'JTE111222333', load_id:L2 } })
{ const n = fixtures.__writes.find(w => w.table==='customer_notifications')?.v
  ok('cargo the last carton completes the line and tells the customer once', r.status===200 && r.body.cartons.complete===true && r.body.cartons.missing===0 && n?.event_key===`cargo:${IT1}:erbil-cartons` && n.kind==='cargo_erbil_cartons' && n.body.includes('⁦3/3⁩'), JSON.stringify([r.body.cartons, n]))
  ok('one completed line does not complete the rest of the load', !r.body.other_load && r.body.load_cartons.receipt_status==='partial' && !r.body.scan.load_arrived, JSON.stringify(r.body)) }
r = await get('warehouse_erbil', `view=load&id=${L2}`)
{ const it = r.body.items?.find(i => i.id===IT1)
  ok('cargo load detail counts cartons in Erbil per line and per load', it?.cartons_expected===3 && it.cartons_in_erbil===3 && it.cartons_registered===3 && r.body.load.cartons_expected===4 && r.body.load.cartons_in_erbil===3, JSON.stringify([it, r.body.load])) }
r = await get('warehouse_erbil', `view=item&id=${IT1}`)
ok('cargo line detail lists scanned stickers and carton progress', r.body.cartons?.complete===true && r.body.sticker_set?.stickers.every(x => x.erbil_scanned_at) && r.body.parcels[0]?.erbil_scanned_at, JSON.stringify(r.body))
for (const [err, status, code] of [['cargo_parcel_not_found', 404, 'parcel_not_found'], ['cargo_load_not_shipped', 409, 'load_not_shipped'], ['cargo_load_closed', 409, 'load_closed']]) {
  reset(); fixtures.__rpcError = err; r = await post('warehouse_erbil', { action:'erbil_scan', data:{ tracking:'JTE999' } })
  ok(`cargo erbil scan: ${err} -> ${status}`, r.status===status && r.body.code===code, JSON.stringify(r))
}
delete fixtures.__rpcError
reset(); r = await post('warehouse_erbil', { action:'erbil_scan', data:{ tracking:'<x>' } }); ok('cargo erbil scan of an invalid code -> 400', r.status===400 && !fixtures.__rpc.length, JSON.stringify(r))

// Forwarding protects both the scanner result and the proof transaction.
{
  const ticket=IT2,form={action:'deliver',item_ids:IT1,receiver:'Example',delivery_driver:'Carrier',
    instructions:JSON.stringify({[IT1]:ticket})}
  reset()
  fixtures.gc_erbil_release_v1=[{item_id:IT1,request_id:ticket,mode:'hold',assigned:false,ready:true}]
  r=await get('warehouse_erbil','view=delivery&code=1001')
  ok('held label leaves ready list',!r.body.ready.some(x=>x.id===IT1)&&r.body.waiting.some(x=>x.id===IT1&&x.erbil_choice.mode==='hold'))
  r=await multipart('warehouse_erbil',form,[photo()])
  ok('no proof upload on hold',r.status===409&&r.body.code==='on_hold'&&!fixtures.__uploads.length)
  fixtures.gc_erbil_release_v1=[{item_id:IT1,request_id:ticket,mode:'forward',city:'Duhok',assigned:false,ready:true}]
  r=await get('driver','view=delivery&code=1001')
  ok('a generic driver scan cannot read city or ticket',r.body.waiting.some(x=>x.id===IT1&&x.erbil_choice.mode==='restricted')&&!JSON.stringify(r.body).includes('Duhok'))
  r=await multipart('driver',form,[photo()])
  ok('forwarding requires Erbil staff or authorized driver route',r.status===403&&!fixtures.__uploads.length)
  r=await multipart('warehouse_erbil',{...form,instructions:JSON.stringify({[IT1]:C1})},[photo()])
  ok('stale customer decision rejected before uploads',r.status===409&&r.body.code==='choice_changed'&&!fixtures.__uploads.length)
  r=await multipart('warehouse_erbil',{...form,delivery_driver:''},[photo()])
  ok('carrier required before uploads',r.status===400&&!fixtures.__uploads.length)
  fixtures.__rpcResults.gc_erbil_handover_v1=a=>({items:fixtures.__rpcResults.cargo_deliver_v1(a)})
  r=await multipart('warehouse_erbil',form,[photo()])
  const rpc=fixtures.__rpc.find(entry=>entry.name==='gc_erbil_handover_v1')
  ok('photo proof bound to the exact approved instruction',r.status===200&&r.body.delivered===1&&rpc.args.p_requests[IT1]===ticket&&rpc.args.p_pin===null)
  delete fixtures.gc_erbil_release_v1
}

{
  reset()
  const person=fixtures.customer_directory.find(x=>x.id===C1)
  Object.assign(person,{phone:null,phone2:null,whatsapp_phone:null,auth_user_id:null})
  const line=async(role)=>(await get(role,'view=load&id='+L2)).body.items?.find(i=>i.id===IT1)
  const intake=await line('warehouse_uae')
  ok('intake can spot missing contact details without receiving the directory record',
    intake?.contact_check?.needs_phone && intake.contact_check.needs_portal &&
    Object.keys(intake.contact_check).length===2 && !('phone' in intake) && !('auth_user_id' in intake))
  Object.assign(person,{phone2:'01234567890',auth_user_id:'account-id'})
  const complete=await line('warehouse_erbil')
  ok('profile check recognises the second number and existing portal',complete?.contact_check?.needs_phone===false &&
    complete.contact_check.needs_portal===false && !JSON.stringify(complete).includes('01234567890'))
  const driver=await line('driver')
  ok('delivery staff receive no profile checks', !driver || !('contact_check' in driver))
  fixtures.customer_directory=[]
  ok('no directory row is unknown rather than a missing number', (await line('admin'))?.contact_check===null)
}

// A scanner, a link and the final POST must all respect the same group check.
for (const stage of ['incomplete','blocked','held','assigned','unknown']) {
  reset()
  if (stage==='unknown') fixtures.gc_erbil_handover_batches_v1=[]
  else fixtures.gc_erbil_handover_batches_v1[0].stage=stage
  const detail=await get('warehouse_erbil','view=load&id='+L2)
  const looked=await get('warehouse_erbil','view=delivery&code=1001')
  const refusal=await multipart('warehouse_erbil',{action:'deliver',item_ids:IT1},[photo()])
  ok('handover protects '+stage+' before a photo upload',
    detail.body.items?.find(i=>i.id===IT1)?.handover_stage===stage &&
    looked.body.waiting?.some(i=>i.id===IT1) && !looked.body.ready?.length &&
    refusal.status===409 && !fixtures.__uploads.length,JSON.stringify([detail.status,looked.status,refusal.status]))
}
// delivery: scan any carton, see what is ready, photograph the hand-over
reset(); r = await get('driver', 'view=delivery&tracking=jte111222333')
ok('cargo delivery lookup by a carton names the customer and lists what is ready', r.status===200 && r.body.customer?.gc_code==='GC-1001' && r.body.customer_key===C1 && r.body.scanned?.tracking_number==='JTE111222333' && r.body.ready.some(i => i.id===IT1 && i.load_code==='53') && r.body.ready.every(i => !('amount_usd' in i)), JSON.stringify(r.body))
reset(); r = await get('delivery', 'view=delivery&code=1001'); ok('cargo delivery lookup by GC code', r.status===200 && r.body.customer?.id===C1 && r.body.ready.length>=1, JSON.stringify(r.body))
reset(); r = await get('driver', 'view=delivery&key=hiper'); ok('cargo delivery lookup of a walk-in sender by name (from a line on screen)', r.status===200 && r.body.customer_key==='HIPER' && r.body.waiting.length===1 && r.body.customer?.name==='HIPER', JSON.stringify(r.body))
reset(); r = await get('driver', `view=delivery&key=${C1.toUpperCase()}`); ok('cargo delivery lookup by directory id', r.status===200 && r.body.customer?.gc_code==='GC-1001', JSON.stringify(r.body))
reset(); r = await get('driver', 'view=delivery&tracking=NOPE1234'); ok('cargo delivery lookup of an unknown carton -> 404', r.status===404 && r.body.code==='parcel_not_found', JSON.stringify(r))
reset(); r = await get('warehouse_uae', 'view=delivery&code=1001'); ok('cargo delivery lookup by Dubai staff -> 403', r.status===403, JSON.stringify(r))
reset(); fixtures.cargo_load_items[1].erbil_arrived_at = null; r = await get('driver', 'view=delivery&code=HIPER')
ok('cargo delivery lookup needs a GC code or a carton', r.status===400 || r.status===404, JSON.stringify(r))
reset(); r = await multipart('driver', { action:'deliver', item_ids:IT1, receiver:'Ali' })
ok('cargo delivery without a photo is refused', r.status===400 && !fixtures.__rpc.length, JSON.stringify(r))
reset(); r = await multipart('driver', { action:'deliver', item_ids:`${IT1},${IT2}` }, [photo()])
ok('cargo one delivery is one customer', r.status===400 && r.body.code==='mixed_customers' && !fixtures.__uploads.length, JSON.stringify(r))
reset(); r = await multipart('driver', { action:'deliver', item_ids:IT2 }, [photo()])
ok('cargo delivery of goods not yet weighed in Erbil is refused before any upload', r.status===409 && r.body.code==='not_arrived' && !fixtures.__uploads.length, JSON.stringify(r))
reset(); fixtures.cargo_load_items[0].delivered_at = '2026-12-10T00:00:00Z'; r = await multipart('driver', { action:'deliver', item_ids:IT1 }, [photo()])
ok('cargo goods delivered already cannot be delivered again', r.status===409 && r.body.code==='already_delivered' && !fixtures.__uploads.length, JSON.stringify(r))
reset(); r = await multipart('warehouse_uae', { action:'deliver', item_ids:IT1 }, [photo()]); ok('cargo delivery by Dubai staff -> 403', r.status===403, JSON.stringify(r))
reset(); r = await multipart('driver',{action:'deliver',item_ids:IT1,receipt_code:'123456'},[photo()])
ok('reject short receipt code before upload',r.status===400&&!fixtures.__uploads.length)
reset(); r = await multipart('driver',{action:'deliver',item_ids:IT1+','+IT2,receipt_code:'01234567'},[photo()])
ok('reject expanding a customer code to more lines',r.status===400&&!fixtures.__uploads.length)
reset(); r = await multipart('driver',{action:'deliver',item_ids:IT1,receipt_code:'99999999'},[photo()])
ok('receipt failure never falls back to ordinary delivery',r.status===409&&r.body.code==='receipt_mismatch'&&!fixtures.__rpc.some(x=>x.name==='cargo_deliver_v1')&&!fixtures.__writes.some(x=>x.table==='customer_notifications'))
reset(); r = await multipart('driver',{action:'deliver',item_ids:IT1,receipt_code:'01234567'},[photo()])
ok('one secret, one line and no code in notifications or logs',r.status===200&&r.body.delivered===1&&fixtures.__rpc.some(x=>x.name==='gc_receipt_deliver_v1'&&x.args.p_item===IT1&&!x.args.p_trip)&&!JSON.stringify([fixtures.__writes,r.body]).includes('01234567'))
reset(); r = await multipart('driver', { action:'deliver', item_ids:IT1, receiver:' Ali (brother) ' }, [photo('handover.jpg')])
{ const a = fixtures.__rpc.find(x => x.name==='cargo_deliver_v1')?.args
  const n = fixtures.__writes.find(w => w.table==='customer_notifications')?.v
  ok('cargo delivery records the lines, receiver, driver and photo', r.status===200 && r.body.delivered===1 && a?.p_item_ids.join()===IT1 && a.p_receiver==='Ali (brother)' && a.p_driver==='driver' && a.p_actor==='driver' && a.p_photos.length===1, JSON.stringify([r, a]))
  ok('cargo delivery photos are stored privately', fixtures.__uploads.length===1 && fixtures.__uploads[0].bucket==='warehouse-receipts' && fixtures.__uploads[0].path.startsWith('cargo/delivery/'), JSON.stringify(fixtures.__uploads))
  ok('cargo delivery tells the customer who received the goods', n?.event_key===`cargo:${IT1}:delivered` && n.body.includes('Ali (brother)'), JSON.stringify(n))
  ok('cargo delivery returns a WhatsApp text and is audited', r.body.whatsapp_text.includes('گەیەندران') && r.body.whatsapp_text.includes('وەرگر: Ali (brother)') && lastAudit('delivered_with_photo')?.photos===1, JSON.stringify(r.body)) }
reset(); fixtures.__rpcError = 'cargo_already_delivered'; r = await multipart('wh-erbil', { action:'deliver', item_ids:IT1 }, [photo()])
ok('cargo delivery refused by the database removes the photo', r.status===409 && fixtures.__removed.length===1, JSON.stringify([r, fixtures.__removed])); delete fixtures.__rpcError

// customer accounts: payments, debts, voiding
reset(); r = await get('finance', 'view=account&code=GC-1001')
ok('cargo account shows the customer, lines with loads, balance and payments', r.status===200 && r.body.customer?.gc_code==='GC-1001' && r.body.customer.key===C1 && r.body.balance.due_usd===375 && r.body.lines.length===2 && r.body.lines.every(l => l.load_code) && r.body.payments.length===0 && r.body.fx_iqd_per_usd===1680, JSON.stringify(r.body))
for (const who of ['driver', 'warehouse_erbil', 'operations']) { reset(); r = await get(who, 'view=account&code=GC-1001'); ok(`cargo account by ${who} -> 403`, r.status===403, JSON.stringify(r)) }
reset(); r = await get('accountant', 'view=account&key=hiper'); ok('cargo account of a walk-in sender by name', r.status===200 && r.body.customer.key==='HIPER' && r.body.lines.length===1 && r.body.balance.due_usd===20, JSON.stringify(r.body))
reset(); r = await get('accountant', 'view=account&key=NOBODY'); ok('cargo account of a name with no cargo -> 404', r.status===404, JSON.stringify(r))
reset(); r = await post('finance', { action:'record_payment', data:{ gc_code:'gc 1001', currency:'iqd', amount:'168000', fx_iqd_per_usd:1680, method:'cash', note:'part of 53', received_on:'2026-12-12', load_id:L2 } })
{ const a = fixtures.__rpc.find(x => x.name==='cargo_record_payment_v1')?.args
  const n = fixtures.__writes.find(w => w.table==='customer_notifications')?.v
  ok('cargo payment is recorded for the customer in IQD with its rate', r.status===200 && a?.p_customer_key===C1 && a.p_directory_customer_id===C1 && a.p_gc_code==='GC-1001' && a.p_customer_label==='Ahmad' && a.p_currency==='IQD' && a.p_amount===168000 && a.p_fx===1680 && a.p_method==='cash' && a.p_load_id===L2 && a.p_received_on==='2026-12-12' && a.p_actor==='finance', JSON.stringify([r, a]))
  ok('cargo payment comes back in the account with who took it and the cash book flag', r.body.payment?.amount_usd===100 && r.body.payment.in_cash_book===true && r.body.account?.payments[0]?.created_by==='finance' && r.body.account.payments[0].load_code==='53', JSON.stringify(r.body))
  ok('cargo payment sends the customer a receipt and is audited', n?.event_key===`cargo-pay:${r.body.payment?.id}` && n.kind==='cargo_payment' && n.body.includes('168,000 IQD') && lastAudit('payment_recorded')?.amount_usd===100, JSON.stringify([n, fixtures.__writes])) }
{
  const bill = extra => post('accountant',{action:'record_payment',data:{
    request_id:IT2,market_rate_id:IT1,gc_code:'GC-1001',fx_iqd_per_usd:'1687.5',amount:'168750',currency:'IQD',...extra}})
  reset()
  fixtures.__rpcErrors = {gc_record_market_payment:{message:'cargo_market_rate_changed'}}
  r=await bill({})
  ok('a changed market payment returns a recoverable conflict without falling back',r.status===409 && r.body.code==='payment_fx_changed' &&
    fixtures.__rpc.length===1 && fixtures.__rpc[0].name==='gc_record_market_payment' &&
    fixtures.__rpc[0].args.p_rate_id===IT1 && !fixtures.__writes.length,JSON.stringify(r))
  delete fixtures.__rpcErrors
  reset()
  for (const invalid of ['50','16875','168750','1687.555']) {
    r=await bill({fx_iqd_per_usd:invalid})
    ok('invalid IQD receipt unit is rejected before posting '+invalid,r.status===400 && !fixtures.__rpc.length && !fixtures.__writes.length)
  }
  r=await bill({currency:'USD'})
  ok('a market rate id is never applied to a dollar payment',r.status===400 && !fixtures.__rpc.length)
  const submit = request_id => post('accountant', { action:'record_payment', data:{ gc_code:'GC-1001', amount:8, request_id } })
  reset()
  for (const invalid of [null, '', 'invalid']) {
    r = await submit(invalid)
    ok('cargo rejects a malformed request ID instead of posting without one', r.status===400 && !fixtures.__rpc.length, JSON.stringify(r))
  }
  fixtures.__rpcResults.cargo_record_payment_v2 = a => {
    const prior = fixtures.cargo_payments.find(p => p.request_id === a.p_request_id)
    if (prior) return { ...prior, replayed:true }
    const receipt = fixtures.__rpcResults.cargo_record_payment_v1(a)
    receipt.request_id = a.p_request_id
    return { ...receipt, replayed:false }
  }
  const first = await submit(IT1), again = await submit(IT1)
  ok('cargo retries confirm the original receipt without a second posting', first.status===200 && again.status===200
    && first.body.payment?.replayed===false && again.body.payment?.replayed===true && first.body.payment.id===again.body.payment.id
    && fixtures.cargo_payments.length===1 && fixtures.__rpc.length===2
    && fixtures.__rpc.every(x=>x.name==='cargo_record_payment_v2' && x.args.p_request_id===IT1), JSON.stringify([first,again]))
  ok('cargo retries do not duplicate the receipt notification or log a second collection',
    fixtures.__writes.filter(w=>w.table==='customer_notifications' && w.v.kind==='cargo_payment').length===1
    && fixtures.__writes.filter(w=>w.table==='staff_activity_log' && w.v.action==='cargo.payment_recorded').length===1, JSON.stringify(fixtures.__writes))
  r = await submit(IT2)
  ok('separate forms can record equal amounts', r.status===200 && r.body.payment?.id!==first.body.payment.id && fixtures.cargo_payments.length===2, JSON.stringify(r))
  reset()
  fixtures.__rpcError='cargo_payment_request_changed'
  r = await submit(IT1)
  delete fixtures.__rpcError
  ok('cargo rejects a changed payment on the same request without retrying the old RPC',
    r.status===409 && r.body.code==='payment_request_changed' && fixtures.__rpc.length===1
    && fixtures.__rpc[0].name==='cargo_record_payment_v2' && !fixtures.__writes.length, JSON.stringify(r))
  reset()
  fixtures.__rpcResults.cargo_record_payment_v2 = { id:IT1, request_id:IT2, replayed:false }
  r = await submit(IT1)
  ok('cargo will not show success or notify for another request ID', r.status===500 && fixtures.__rpc.length===1 && !fixtures.__writes.length, JSON.stringify(r))
}
for (const [data, why] of [[{ gc_code:'GC-1001', currency:'IQD', amount:1000 }, 'IQD without a rate'], [{ gc_code:'GC-1001', amount:0 }, 'zero'], [{ gc_code:'GC-1001', amount:-5 }, 'negative'], [{ gc_code:'GC-1001', amount:5, method:'bitcoin' }, 'unknown method'],
  [{ gc_code:'GC-1001', amount:5, currency:'EUR' }, 'other currency'], [{ gc_code:'GC-1001', amount:5, received_on:'12/12/2026' }, 'bad date'], [{ gc_code:'GC-1001', amount:5, note:'x'.repeat(501) }, 'long note']]) {
  reset(); r = await post('accountant', { action:'record_payment', data }); ok(`cargo payment refused: ${why}`, r.status===400 && !fixtures.__rpc.length, JSON.stringify(r))
}
reset(); r = await post('accountant', { action:'record_payment', data:{ gc_code:'GC-9999', amount:5 } }); ok('cargo payment for an unknown customer -> 404', r.status===404 && !fixtures.__rpc.length, JSON.stringify(r))
reset(); r = await post('accountant', { action:'record_payment', data:{ customer_key:'nobody', amount:5 } }); ok('cargo payment for a name with no cargo -> 404', r.status===404 && !fixtures.__rpc.length, JSON.stringify(r))
reset(); r = await post('accountant', { action:'record_payment', data:{ customer_key:'hiper', amount:'12,5', method:'transfer' } })
ok('cargo payment of a walk-in sender, transfer, comma decimal', r.status===200 && fixtures.__rpc.at(-1)?.args.p_customer_key==='HIPER' && fixtures.__rpc.at(-1).args.p_amount===12.5 && fixtures.__rpc.at(-1).args.p_gc_code===null && r.body.payment.in_cash_book===false, JSON.stringify([r, fixtures.__rpc]))
for (const who of ['driver', 'warehouse_erbil', 'warehouse_uae', 'operations']) { reset(); r = await post(who, { action:'record_payment', data:{ gc_code:'GC-1001', amount:5 } }); ok(`cargo payment by ${who} -> 403`, r.status===403 && !fixtures.__rpc.length, JSON.stringify(r)) }
reset(); await post('finance', { action:'record_payment', data:{ gc_code:'GC-1001', amount:50 } }); { const pid = fixtures.cargo_payments[0].id
  r = await post('finance', { action:'void_payment', data:{ id:pid, reason:'typed twice' } }); ok('cargo finance cannot void a payment', r.status===403, JSON.stringify(r))
  r = await post('accountant', { action:'void_payment', data:{ id:pid, reason:'' } }); ok('cargo voiding needs a reason', r.status===400, JSON.stringify(r))
  r = await post('accountant', { action:'void_payment', data:{ id:pid, reason:'typed twice' } })
  { const a = fixtures.__rpc.find(x => x.name==='cargo_void_payment_v1')?.args
    ok('cargo accountant voids a payment with the reason; it stays listed as voided', r.status===200 && a?.p_payment_id===pid && a.p_reason==='typed twice' && a.p_actor==='accountant' && r.body.account.payments[0]?.voided_at && r.body.account.payments[0].void_reason==='typed twice' && r.body.account.payments[0].voided_by==='accountant', JSON.stringify([r, a]))
    ok('cargo voiding is audited', lastAudit('payment_voided')?.reason==='typed twice', JSON.stringify(fixtures.__writes)) }
  fixtures.__rpcError = 'cargo_payment_already_voided'; r = await post('accountant', { action:'void_payment', data:{ id:pid, reason:'again' } }); ok('cargo voiding twice -> 409', r.status===409 && r.body.code==='already_voided', JSON.stringify(r)); delete fixtures.__rpcError }
for (const [action, data] of [
  ['record_payment', { gc_code:'GC-1001', amount:5, method:'cash' }],
  ['void_payment', { id:IT1, reason:'cash correction' }]
]) {
  reset(); fixtures.__rpcError='gc_period_locked'
  r = await post('accountant', { action, data })
  delete fixtures.__rpcError
  ok('closed cash period blocks '+action+' without posting success', r.status===409 && r.body.code==='period_locked'
    && !r.body.error.includes('gc_period_locked') && !lastAudit('payment_recorded') && !lastAudit('payment_voided')
    && !fixtures.__writes.some(w=>w.table==='customer_notifications'), JSON.stringify(r))
}
reset(); r = await get('finance', 'view=debts')
ok('cargo debts list every customer who owes, with the total', r.status===200 && r.body.debtors.length===2 && r.body.total_due_usd===395 && r.body.debtors.some(d => d.gc_code==='GC-1001' && d.due_usd===375), JSON.stringify(r.body))
reset(); r = await get('warehouse_erbil', 'view=debts'); ok('cargo debts for field staff -> 403', r.status===403, JSON.stringify(r))

// The staff dashboard uses the same source as the load list and customer statement.
{
  reset()
  const baseLoad = fixtures.cargo_loads[0]
  fixtures.cargo_loads = Array.from({length:205}, (_,i) => ({ ...baseLoad, id:'load-'+String(i).padStart(4,'0'), load_code:'WAY-'+i }))
  fixtures.gc_erbil_load_totals = fixtures.cargo_loads.map(l=>({load_id:l.id, boxes:2}))
  fixtures.__page = (table,range,page,count) => ({ data:table==='gc_erbil_load_totals'?page.slice(0,17):page, count, error:null })
  const first = await get('warehouse_erbil','view=loads'), next = await get('warehouse_erbil','view=loads&offset=200')
  ok('dashboard list has a stable total, reads beyond row 200, and retains cargo permissions', first.status===200 &&
    first.body.total_loads===205 && first.body.loads.length===200 && next.body.loads.length===5 &&
    new Set([...first.body.loads,...next.body.loads].map(l=>l.id)).size===205 && !('amount_usd' in next.body.loads[0]))
  ok('a capped totals query still reports every carton', [...first.body.loads,...next.body.loads].every(l=>l.boxes===2))
  fixtures.__page = (table,range,page,count) => ({ data:table==='gc_erbil_load_totals'?[]:page, count, error:null })
  const broken = await get('finance','view=loads')
  ok('missing carton totals do not appear as empty loads', broken.status===503 && !broken.body.loads && broken.body.code==='report_incomplete')
  delete fixtures.__page
  reset()
  fixtures.__page = (table,range,page,count) => ({ data:table==='cargo_loads'?page.slice(0,1):page, count, error:null })
  const complete = await get('finance','view=account&code=GC-1001')
  ok('each ledger line keeps its own load code under a short response limit', complete.status===200 &&
    complete.body.lines.length===2 && complete.body.lines.every(l=>l.load_code===(l.load_id===L2?'53':'CN-SEA-1')))
  delete fixtures.__page
  ok('a negative load offset is invalid', (await get('admin','view=loads&offset=-1')).status===400)
  reset()
  fixtures.cargo_customer_balances = [
    {customer_key:'one', billed_usd:'125.40', paid_usd:'10.20', due_usd:'115.20', unpriced_lines:2},
    {customer_key:'two', billed_usd:'0', paid_usd:'15.70', due_usd:'-15.70', unpriced_lines:0},
    {customer_key:'three', billed_usd:'5.08', paid_usd:'0', due_usd:'5.08', unpriced_lines:1}
  ]
  const summary = await get('accountant','view=account_summary')
  ok('summary shows amounts across all accounts, never offsets customer debt with a different customer credit and omits identities',
    summary.status===200 && JSON.stringify(summary.body.summary)===JSON.stringify({billed_usd:130.48,paid_usd:25.9,due_usd:120.28,credit_usd:15.7,debtors:2,unpriced_lines:3})
    && !JSON.stringify(summary.body).includes('customer_key'), JSON.stringify(summary.body))
  ok('field staff cannot see customer totals', (await get('warehouse_erbil','view=account_summary')).status===403)
  {
    const saved=fixtures.cargo_payments,owner='00000000-0000-4000-8000-000000000105'
    const receipt={id:'advance',customer_key:owner,directory_customer_id:owner,customer_label:'Same',
      amount_usd:1.5,received_on:'2026-12-15',voided_at:null,load_id:null}
    fixtures.cargo_payments=[receipt,{...receipt,id:'from-view',customer_key:'one'},
      {...receipt,id:'not-active',voided_at:'2026-12-16'}]
    const withCredit=await get('accountant','view=account_summary')
    ok('unallocated credit affects receipts once and cannot offset other debt',withCredit.status===200 &&
      withCredit.body.summary.paid_usd===27.4 && withCredit.body.summary.credit_usd===17.2 &&
      withCredit.body.summary.due_usd===120.28 && withCredit.body.summary.debtors===2)
    fixtures.cargo_payments=[{...receipt,customer_key:'Unmatched'}]
    ok('a mismatched directory ID cannot produce an apparently complete balance', (await get('accountant','view=account_summary')).status===503)
    fixtures.cargo_payments=saved
  }
  const flat={...summary.body.summary,complete:true,not_for_export:'private'}
  fixtures.gc_cargo_account_totals_v1=[flat]
  fixtures.cargo_customer_balances[1].paid_usd=null
  const aggregate=await get('accountant','view=account_summary')
  ok('one aggregate row gives the same numbers and no private fields',aggregate.status===200 &&
    JSON.stringify(aggregate.body.summary)===JSON.stringify(summary.body.summary))
  for (const problem of [{complete:false},{credit_usd:null},{debtors:-1},{billed_usd:'0'},{unpriced_lines:0.1}]) {
    fixtures.gc_cargo_account_totals_v1=[{...flat,...problem}]
    ok('reject incomplete aggregate '+JSON.stringify(problem),(await get('accountant','view=account_summary')).status===503)
  }
  delete fixtures.gc_cargo_account_totals_v1
  ok('unknown balance does not yield a zero summary', (await get('admin','view=account_summary')).status===503)
}
// Customer profiles count distinct loads. A name or GC lookalike does
// not bring another person's balance into a profile.
{
  reset()
  const extra='00000000-0000-4000-8000-000000000105'
  fixtures.cargo_load_items[1].customer_label='Ahmad'
  fixtures.cargo_load_items[1].gc_code='GC-1001'
  fixtures.cargo_load_items.push({...fixtures.cargo_load_items[0], id:barcodeId})
  fixtures.cargo_customer_balances[0].lines=3
  fixtures.cargo_customer_balances[0].unpriced_lines=1
  fixtures.cargo_payments.push({id:'prepaid',customer_key:extra,directory_customer_id:extra,customer_label:'Ahmad',
    received_on:'2026-12-15',amount_usd:1.5,voided_at:null,load_id:null})
  const tables=new Set()
  fixtures.__page=(table,range,page,count)=>{tables.add(table);return {data:page.slice(0,1),count,error:null}}
  const read=role=>get(role,'view=customer_activity')
  const all=await read('admin')
  const own=all.body.activity?.[0]
  ok('profiles: repeated goods on the same load count once under a one-row response limit',
    all.status===200 && all.body.activity.length===1 && own.directory_customer_id===C1 && own.count===2 &&
    own.recent.includes(L2) && own.recent.includes(L4) && all.body.loads.length===2 &&
    Object.keys(all.body.loads[0]).sort().join(',')==='id,load_code,mode,origin,shipped_at,status', JSON.stringify(all.body).slice(0,400))
  ok('profiles: amounts are separated by directory ID, including advances with no load, never by label',
    all.body.balances?.length===2 && all.body.balances.find(b=>b.directory_customer_id===C1)?.due_usd===375 &&
    all.body.balances.find(b=>b.directory_customer_id===C1)?.unpriced_lines===1 &&
    all.body.balances.find(b=>b.directory_customer_id===extra)?.due_usd===-1.5 &&
    !/Ahmad|HIPER|GC-1001|customer_key/.test(JSON.stringify(all.body)))
  tables.clear()
  for(const [role,expected] of [['warehouse_erbil',[L2]],['warehouse_uae',[L2]],['wh-china',[L4]],['wh-usa',[]],['operations',[L2,L4]]]){
    const scoped=await read(role)
    ok('profiles: '+role+' has only local references without amounts', scoped.status===200 &&
      scoped.body.loads.map(l=>l.id).sort().join()===expected.sort().join() &&
      (scoped.body.activity[0]?.count||0)===expected.length &&
      (!expected.length || scoped.body.activity[0].gc_code==='GC-1001') &&
      !/balances|usd|unpriced|amount|rate|payment|customer_label|Ahmad|phone|email|auth_user/.test(JSON.stringify(scoped.body)))
  }
  ok('profiles: no finance query for warehouse or operations', !tables.has('cargo_customer_balances') && !tables.has('cargo_payments'))
  fixtures.cargo_load_items[0].gc_code='GC-9999'
  const inconsistent=await read('warehouse_uae')
  ok('profiles: two different codes on the same directory ID cannot generate a label',
    inconsistent.status===200 && !inconsistent.body.activity[0].gc_code)
  fixtures.cargo_load_items[0].gc_code='GC-1001'
  ok('profiles: drivers cannot request the directory', (await read('driver')).status===403)
  delete fixtures.__page
  fixtures.cargo_customer_balances[0].lines=2
  const changed=await read('finance')
  ok('profiles: line mismatches suppress amounts but keep the shipment list', changed.body.balances===null && changed.body.activity?.[0]?.count===2)
  reset()
  for(let i=0;i<18;i++){
    const id='more-'+i
    fixtures.cargo_loads.push({...fixtures.cargo_loads[0],id,opened_at:'2026-11-'+String(10+i)})
    fixtures.cargo_load_items.push({...fixtures.cargo_load_items[0],id:'item-'+i,load_id:id})
  }
  const recent=await read('operations')
  ok('profiles: bound recent links without truncating the full count',recent.body.activity?.[0]?.count===20 &&
    recent.body.activity[0].recent.length===12 && recent.body.loads.length===12)
  fixtures.__page=(table,range,page,count)=>({data:table==='cargo_load_items'?[]:page,count,error:null})
  const gap=await read('admin')
  ok('profiles: a truncated index does not become an empty profile',gap.status===503 && !gap.body.activity)
  delete fixtures.__page
  reset()
}
{
  reset()
  const sample={item_type:'SEA',cbm:2,weight_kg:230,rate_usd_per_kg:120,amount_usd:240}
  const summary=(rate,cost=null)=>lastModule.loadSummary({billing_unit:'cbm',mode:'sea',carrier_rates:{SEA:rate},final_cost_usd:cost},
    [sample],[{item_type:'SEA',carrier_usd_per_kg:null}],{money:true})
  ok('unknown carrier cost is not free',summary(null).total.margin_state==='incomplete' &&
    summary('').types[0].profit_usd===null && summary(null).total.missing_carrier_rates===1)
  ok('real zero and confirmed total cost are distinguished from a quote',
    summary(0).total.margin_state==='estimated' && summary(0).total.profit_usd===240 &&
    summary(null,100).total.margin_state==='confirmed_cost' && summary(null,100).total.profit_usd===140)
  sample.cbm=null
  ok('missing volume makes the type margin unavailable even with recorded weight',
    summary(2).types[0].profit_usd===null && summary(2,100).total.margin_state==='incomplete')
}
// dashboard: receipts per day, loads on the way, what waits in Erbil; money for money roles
const erbilToday = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10)
reset(); fixtures.cargo_load_items[2].dubai_received_dates = [erbilToday]; r = await get('warehouse_erbil', 'view=dashboard')
ok('cargo dashboard for field staff: days, loads and Erbil work, no money', r.status===200 && r.body.received.length===7 && r.body.received[0].date===erbilToday && r.body.received[0].lines===1 && r.body.totals.awaiting_weigh===1 && r.body.totals.awaiting_delivery===0 && r.body.totals.ready_lines===0 && r.body.totals.review_lines===1 && r.body.arrived[0]?.load_code==='53' && !('money' in r.body), JSON.stringify(r.body))
{
  const state = fixtures.gc_erbil_handover_totals_v1[0]
  for (const key of ['decision_lines','held_lines','assigned_lines','ready_lines']) {
    for (const k of Object.keys(state)) if (k!=='load_id') state[k] = Number(k===key)
    const list = await get('warehouse_erbil','view=loads')
    const dash = await get('warehouse_erbil','view=dashboard')
    const row = list.body.loads?.find(l => l.id===L2)
    const n = key==='ready_lines' ? 1 : 0
    ok('both dashboards agree on '+key, list.status===200 && dash.status===200 &&
      row[key]===1 && row.ready_lines===n && dash.body.totals.awaiting_delivery===n &&
      dash.body.arrived[0].ready_lines===n && !('items' in row) && !('customer_id' in row),JSON.stringify(row))
  }
  state.ready_lines = 2
  const changed = await get('warehouse_erbil','view=dashboard')
  ok('stale counts are unavailable rather than a false release',changed.body.totals.ready_lines===null && changed.body.arrived[0].ready_lines===null)
  delete state.ready_lines
  const missing = await get('warehouse_erbil','view=loads')
  ok('incomplete release data does not hide loads or infer eligibility',missing.status===200 && missing.body.loads.find(l=>l.id===L2).ready_lines===null)
}
reset(); fixtures.cargo_payments.push({ id:'p-today', customer_key:C1, amount_usd:40, received_on:erbilToday, voided_at:null, method:'cash' }, { id:'p-void', customer_key:C1, amount_usd:99, received_on:erbilToday, voided_at:'x', method:'cash' })
r = await get('accountant', 'view=dashboard')
{ const m = r.body.money, l2 = m?.loads.find(l => l.load_code==='53')
  ok('cargo dashboard for money roles: profit per load', r.status===200 && l2?.amount_usd===35 && l2.carrier_cost_usd===28.5 && l2.profit_usd===6.5 && !m.loads.some(l => l.status==='receiving'), JSON.stringify(m?.loads))
  ok('cargo dashboard for money roles: debts and payments today (voided not counted)', m.total_due_usd===395 && m.debtors===2 && m.top_debtors.length===2 && m.paid_today_usd===40 && m.paid_month_usd===40, JSON.stringify(m)) }
{
  reset()
  // Small REST caps are common. Continue by rows actually received and
  // never turn a partial reply into a low balance or a zero.
  const n = 1003
  const many = fn => Array.from({length:n}, (_,i)=>fn(i))
  fixtures.cargo_customer_balances = many(i=>({ customer_key:'cust-'+i, lines:1, due_usd:i===n-1?10:1 }))
  fixtures.cargo_payments = many(i=>({ id:'p-'+i, customer_key:C1, received_on:erbilToday, amount_usd:2 }))
  fixtures.cargo_payments.push({ id:'p-future', received_on:'2999-12-31', amount_usd:999 })
  fixtures.__page = (table,range,page,count) => ({ data:page.slice(0,103), count, error:null })
  r = await get('finance', 'view=debts')
  ok('all pages of balances are ranked and added, including the largest on the last page',
    r.status===200 && r.body.debtors?.length===n && r.body.debtors[0].due_usd===10 && r.body.total_due_usd===n+9)
  r = await get('accountant', 'view=dashboard')
  ok('the full journal is counted through today, excluding future dates', r.status===200 &&
    r.body.money?.debtors===n && r.body.money.paid_today_usd===2*n && r.body.money.paid_month_usd===2*n)
  r = await get('accountant', 'view=account&code=GC-1001')
  ok('the account shows the entire payment history', r.status===200 && r.body.payments?.length===n)
  for (const issue of ['missing count','missing rows','duplicate','changed count']) {
    fixtures.__page = (table,range,page,count) => {
      if (table!=='cargo_customer_balances' || !range[0]) return {data:page,count,error:null}
      if (issue==='missing count') return {data:page,count:null,error:null}
      if (issue==='missing rows') return {data:[],count,error:null}
      if (issue==='duplicate') return {data:[fixtures.cargo_customer_balances[0],...page.slice(1)],count,error:null}
      return {data:page,count:count+1,error:null}
    }
    r = await get('finance','view=debts')
    ok('incomplete balance report stops on '+issue, r.status===503 && r.body.code==='report_incomplete' &&
      !('total_due_usd' in r.body) && !r.body.debtors, JSON.stringify(r).slice(0,128))
  }
  delete fixtures.__page
  reset()
  const yesterday = new Date(Date.now()-21*3600000).toISOString().slice(0,10)
  const seal = { id:'first', sealed_at:yesterday+'T21:00:00Z', reopened_at:null }
  fixtures.cargo_load_items = [
    { ...fixtures.cargo_load_items[0], load_id:L3, dubai_received_dates:[erbilToday] },
    { ...fixtures.cargo_load_items[1], registered_in_erbil:true, dubai_received_dates:[erbilToday] },
  ]
  fixtures.cargo_parcels = Array.from({length:7},(_,i)=>({ id:'p'+i, load_id:L3, received_on:erbilToday, kind:'carrier' }))
  fixtures.cargo_parcels.push({id:'direct', kind:'sticker', received_on:erbilToday, cargo_load_items:{registered_in_erbil:true}})
  fixtures.cargo_packed_cartons = [seal, {...seal,id:'reopened',reopened_at:new Date().toISOString()}]
  r = await get('warehouse_erbil','view=dashboard')
  const d = r.body.received?.[0]
  ok('closed load retains the original customer, seven carrier parcels and one sealed carton at Erbil midnight',
    r.status===200 && d?.lines===1 && d.customers===1 && d.parcels===7 && d.cartons===1 &&
    r.body.totals.received_today_parcels===7 && r.body.totals.received_today_cartons===1 && !r.body.money, JSON.stringify(d))
  fixtures.cargo_parcels.push({id:'single',load_id:L2,received_on:erbilToday,kind:'sticker'})
  r = await get('warehouse_erbil','view=dashboard')
  ok('a standalone warehouse sticker adds a carton without adding a carrier parcel', r.body.received?.[0]?.cartons===2 && r.body.received[0].parcels===7)
}
reset(); r = await get('nobody', 'view=dashboard'); ok('cargo dashboard for a non-staff user -> 403', r.status===403, JSON.stringify(r))

// A load that the origin could not register, entered in Erbil by a super admin or an admin.
{
  const NEW='aaaaaaaa-1111-4111-8111-111111111111', LINE='bbbbbbbb-1111-4111-8111-111111111111', REQ='7f3a09c2-0000-4000-8000-000000000001'
  const managers = ['super_admin','admin'], others = ['accountant','finance','operations','warehouse','warehouse_uae','warehouse_erbil','driver']
  const ago = (n) => new Date(Date.now() + 3 * 3600000 - n * 86400000).toISOString().slice(0, 10)
  const inserted = () => fixtures.__writes.find(w => w.table==='cargo_loads' && w.op==='insert')?.v
  const changed = () => fixtures.__writes.find(w => w.table==='cargo_loads' && w.op==='update')?.v
  const logged = (action) => fixtures.__writes.filter(w => w.table==='staff_activity_log' && w.v.action===`cargo.${action}`).map(w => JSON.parse(w.v.details))
  const facts = { origin:'dubai', mode:'land', load_code:'55', arrived_on:ago(0), goods_dates:[ago(6), ago(8), ago(6)], cartons:'40', weight_kg:'1250,5', notes:' Dubai had no internet ' }
  const register = (role, over={}) => post(role, { action:'erbil_register_load', data:{ id:NEW, ...facts, ...over } })

  for (const role of ['super_admin','admin','accountant','warehouse_erbil','warehouse_uae']) {
    reset(); r = await get(role, 'view=loads')
    ok(`cargo only a super admin or admin is offered the Erbil registration (${role})`, r.body.can.register===managers.includes(role), JSON.stringify(r.body.can))
  }
  for (const role of others) {
    reset(); r = await register(role); ok(`cargo registering a load in Erbil by ${role} -> 403`, r.status===403 && !inserted(), JSON.stringify(r))
  }
  for (const role of managers) {
    reset(); r = await register(role)
    const v = inserted(), now = Math.abs(Date.now() - Date.parse(v?.arrived_at)) < 60000
    ok(`cargo ${role} registers a load that is already in Erbil`, r.status===200 && v?.id===NEW && v.status==='arrived' && now && v.registered_in_erbil===true && v.load_code==='55'
      && v.origin==='dubai' && v.mode==='land' && v.billing_unit==='kg' && v.shipped_at===null && v.created_by===role && v.updated_by===role, JSON.stringify([r, v]))
    ok('cargo it keeps the goods days in order, the totals and the reason', JSON.stringify(v?.goods_dates)===JSON.stringify([ago(8), ago(6)]) && v.declared_cartons===40 && v.declared_weight_kg===1250.5
      && v.declared_cbm===null && v.notes==='Dubai had no internet', JSON.stringify(v))
    ok('cargo it starts with the prices and exchange rate of any other load', v?.fx_iqd_per_usd===1680 && v.carrier_name==='DARGUL' && v.carrier_rates.SHEIN===1.25 && v.carrier_rates.IHERB===8, JSON.stringify(v))
    ok('cargo the answer carries the facts and the entry is in the activity log', r.body.load.registered_in_erbil===true && r.body.load.declared_cartons===40 && r.body.load.goods_dates.length===2
      && logged('erbil_load_registered')[0]?.load_code==='55', JSON.stringify([r.body, logged('erbil_load_registered')]))
  }
  reset(); r = await register('admin', { arrived_on:ago(3), shipped_on:ago(9), goods_dates:`${ago(9)}, ${ago(12)}` })
  ok('cargo earlier days are kept at noon in Erbil', r.status===200 && inserted().arrived_at===`${ago(3)}T09:00:00.000Z` && inserted().shipped_at===`${ago(9)}T09:00:00.000Z` && inserted().goods_dates.length===2, JSON.stringify([r, inserted()]))
  reset(); r = await register('admin', { load_code:'', cartons:0, weight_kg:'0', cbm:'', notes:'', goods_dates:[] })
  ok('cargo only the origin and the day are needed; the number follows the last one', r.status===200 && inserted().load_code==='55' && inserted().declared_cartons===null && inserted().declared_weight_kg===null
    && inserted().notes===null && inserted().goods_dates.length===0, JSON.stringify([r, inserted()]))
  reset(); r = await register('admin', { origin:'china', mode:'sea', load_code:'', cbm:'12,345' })
  ok('cargo a sea load is counted in CBM with its own number', r.status===200 && inserted().load_code==='CN-SEA-2' && inserted().billing_unit==='cbm' && inserted().declared_cbm===12.345 && inserted().carrier_name==='SEA FREIGHT', JSON.stringify([r, inserted()]))
  const long = Array.from({ length:63 }, (_, n) => ago(n + 1))
  for (const [why, over] of [['no id', { id:'' }], ['no origin', { origin:'' }], ['no way of transport', { mode:'' }], ['a route that is not served', { origin:'usa', mode:'sea' }], ['a bad number', { load_code:'<54>' }],
    ['an arrival tomorrow', { arrived_on:ago(-1) }], ['an arrival years ago', { arrived_on:'2006-12-24' }], ['no arrival day', { arrived_on:'' }], ['a day that does not exist', { goods_dates:['2026-02-31'] }], ['a goods day after the arrival', { arrived_on:ago(3), goods_dates:[ago(2)] }],
    ['a goods day after the departure', { shipped_on:ago(5), goods_dates:[ago(4)] }], ['a departure after the arrival', { arrived_on:ago(3), shipped_on:ago(2) }], ['63 goods days', { goods_dates:long }],
    ['half a carton', { cartons:1.5 }], ['too many cartons', { cartons:100000 }], ['a negative weight', { weight_kg:-1 }], ['a weight in words', { weight_kg:'ten' }]]) {
    reset(); r = await register('admin', over); ok(`cargo registering with ${why} is refused`, r.status===400 && !inserted(), JSON.stringify(r))
  }
  // The answer was lost and the same form is sent again; or the number is taken by another load.
  reset(); fixtures.cargo_loads.push({ ...fixtures.cargo_loads[1], id:NEW, load_code:'55', registered_in_erbil:true, created_by:'admin' }); r = await register('admin')
  ok('cargo the same form sent again opens the saved load', r.status===200 && r.body.already===true && r.body.load.id===NEW && !inserted() && !logged('erbil_load_registered').length, JSON.stringify(r))
  const twin = { code:'23505', message:'duplicate key value violates unique constraint "cargo_loads_load_code_key"' }
  reset(); fixtures.__insertErrors = { cargo_loads:[twin] }; r = await register('admin', { load_code:'53' })
  ok('cargo a used number names the load that has it', r.status===409 && r.body.code==='load_exists' && r.body.load?.id===L2 && r.body.load.load_code==='53' && r.body.load.status==='arrived' && !logged('erbil_load_registered').length, JSON.stringify(r))
  reset(); fixtures.__insertErrors = { cargo_loads:{ shift(){ fixtures.cargo_loads.push({ ...fixtures.cargo_loads[1], id:NEW, load_code:'55', registered_in_erbil:true, created_by:'admin' }); return twin } } }; r = await register('admin')
  ok('cargo two identical requests at once make one load', r.status===200 && r.body.already===true && r.body.load.id===NEW, JSON.stringify(r))
  reset(); fixtures.__insertErrors = { cargo_loads:[twin, null] }; r = await register('admin', { load_code:'' })
  ok('cargo a suggested number taken a moment before is replaced', r.status===200 && fixtures.__writes.filter(w => w.table==='cargo_loads' && w.op==='insert').length===2, JSON.stringify(r))
  delete fixtures.__insertErrors

  // Corrections, and a load registered by mistake.
  const mine = (over={}) => { reset(); Object.assign(fixtures.cargo_loads[1], { registered_in_erbil:true, arrived_at:`${ago(3)}T09:30:00+00:00`, goods_dates:[], ...over }) }
  const edit = (role, over={}) => { const { origin, mode, ...rest } = facts; return post(role, { action:'update_load', data:{ id:L2, ...rest, ...over } }) }
  mine(); r = await edit('admin', { arrived_on:ago(3), goods_dates:[ago(6)] })
  ok('cargo an admin corrects the facts; an unchanged arrival keeps its hour', r.status===200 && changed().declared_cartons===40 && changed().goods_dates.length===1 && !('arrived_at' in changed()) && changed().load_code==='55' && changed().updated_by==='admin', JSON.stringify([r, changed()]))
  mine(); r = await edit('admin', { arrived_on:ago(4) }); ok('cargo another arrival day is kept at noon', r.status===200 && changed().arrived_at===`${ago(4)}T09:00:00.000Z`, JSON.stringify([r, changed()]))
  mine(); r = await edit('accountant'); ok('cargo an accountant cannot change them', r.status===403 && !changed(), JSON.stringify(r))
  mine({ registered_in_erbil:false }); r = await edit('admin'); ok('cargo the facts of a load from the origin are not typed over', r.status===409 && r.body.code==='not_erbil_load' && !changed(), JSON.stringify(r))
  mine({ status:'closed' }); r = await edit('admin'); ok('cargo a closed load is not changed', r.status===409 && !changed(), JSON.stringify(r))
  mine(); r = await edit('admin', { arrived_on:ago(3), goods_dates:[ago(1)] }); ok('cargo a correction follows the same rules', r.status===400 && r.body.code==='goods_day_late' && !changed(), JSON.stringify(r))
  mine(); fixtures.cargo_load_items[1].dubai_received_dates = [ago(7), ago(3)]; r = await edit('admin', { arrived_on:ago(4), goods_dates:[] })
  ok('cargo the arrival cannot be moved before the goods days of a line', r.status===400 && r.body.code==='goods_day_late' && !changed(), JSON.stringify(r))
  mine(); fixtures.cargo_load_items[1].dubai_received_dates = [ago(7), ago(4)]; r = await edit('admin', { arrived_on:ago(4), goods_dates:[] }); ok('cargo it can be moved to the last of them', r.status===200, JSON.stringify(r))
  mine(); r = await post('admin', { action:'set_load_status', data:{ id:L2, status:'shipped' } }); ok('cargo a load registered in Erbil is never put back on the way', r.status===409 && r.body.code==='erbil_load' && !changed(), JSON.stringify(r))
  for (const role of others) { mine(); r = await post(role, { action:'erbil_delete_load', data:{ id:L2 } }); ok(`cargo deleting an Erbil load by ${role} -> 403`, r.status===403 && !fixtures.__rpc.length, JSON.stringify(r)) }
  mine(); r = await post('admin', { action:'erbil_delete_load', data:{ id:L2 } })
  ok('cargo an empty load is deleted by the database', r.status===200 && r.body.deleted===L2 && fixtures.__rpc[0]?.name==='cargo_erbil_delete_load_v1' && fixtures.__rpc[0].args.p_load===L2 && fixtures.__rpc[0].args.p_actor==='admin'
    && logged('erbil_load_deleted')[0]?.load_code==='53', JSON.stringify([r, fixtures.__rpc]))
  mine(); fixtures.__rpcErrors = { cargo_erbil_delete_load_v1:{ message:'cargo_load_not_empty' } }; r = await post('admin', { action:'erbil_delete_load', data:{ id:L2 } })
  ok('cargo a load with goods is not deleted', r.status===409 && r.body.code==='load_not_empty' && !logged('erbil_load_deleted').length, JSON.stringify(r)); delete fixtures.__rpcErrors

  // The goods of one customer: line, cartons, weight, price, photos and notice in one save.
  const line = (args, over={}) => ({ id:LINE, load_id:args.p_load, ...args.p_line, registered_in_erbil:true, billing_unit:'kg', amount_usd:Math.round((args.p_line.cbm ?? args.p_line.weight_kg ?? 0) * (args.p_line.rate_usd_per_kg ?? 0) * 100) / 100, erbil_arrived_at:args.p_line.weight_kg ? 'x' : null, updated_at:'2026-12-25T12:00:00Z', ...over })
  const goods = (result) => { reset(); Object.assign(fixtures.cargo_loads[1], { arrived_at:`${ago(2)}T09:00:00+00:00` }); Object.assign(fixtures.__rpcResults, { cargo_erbil_register_line_v2:result ?? (a => ({ item:line(a) })), cargo_erbil_labels_v1:{ taken:[], owners:[] } }) }
  const save = (role, over={}, photos=[]) => multipart(role, { action:'erbil_register_line', load_id:L2, request:REQ, gc_code:'gc 1001', item_type:'shein', boxes:3, weight_kg:'24,5', ...over }, photos)
  const sent = () => fixtures.__rpc.find(x => x.name==='cargo_erbil_register_line_v2')?.args
  for (const role of others) { goods(); r = await save(role, {}, [photo()]); ok(`cargo registering goods in Erbil by ${role} -> 403`, r.status===403 && !sent() && !fixtures.__uploads.length, JSON.stringify(r)) }
  goods(); r = await save('admin', { rate_usd_per_kg:'1,5', dates:`${ago(6)},${ago(8)}`, pieces:12 }, [photo()])
  { const a = sent(), l = a?.p_line, n = notices()[0]
    ok('cargo an admin registers goods in one save', r.status===200 && a?.p_load===L2 && a.p_actor==='admin' && a.p_add_to===null && l.directory_customer_id===C1 && l.gc_code==='GC-1001' && l.customer_label==='Ahmad' && l.item_type==='SHEIN'
      && l.boxes===3 && l.pieces===12 && l.weight_kg===24.5 && l.cbm===null && l.rate_usd_per_kg===1.5 && l.dubai_received_dates.join()===[ago(8), ago(6)].join() && l.erbil_photos.length===1, JSON.stringify([r, a]))
    ok('cargo its cartons are named after the save, so a repeat finds them', a?.p_codes.join()==='GC-1001-7F3A09C2-C001,GC-1001-7F3A09C2-C002,GC-1001-7F3A09C2-C003' && r.body.sticker_set.stickers.length===3
      && r.body.sticker_set.stickers[2].code==='GC-1001-7F3A09C2-C003' && r.body.sticker_set.stickers[2].total===3 && r.body.sticker_set.load_code==='53', JSON.stringify([a?.p_codes, r.body.sticker_set]))
    ok('cargo its photo is kept with the Erbil photos', fixtures.__uploads[0]?.path.startsWith(`cargo/${L2}/erbil/`) && !fixtures.__removed.length, JSON.stringify(fixtures.__uploads))
    ok('cargo the customer is told that the goods arrived, with kg and amount', n?.kind==='cargo_erbil_arrived' && n.event_key===`cargo:${LINE}:erbil` && n.title==='کاڵاکانت گەیشتنە هەولێر' && /24\.5 kg/.test(n.body) && /36\.75\$/.test(n.body) && /IQD/.test(n.body), JSON.stringify(n))
    ok('cargo the WhatsApp text says the same', /گەیشتنە کۆگای هەولێر/.test(r.body.whatsapp_text) && /24\.5 kg/.test(r.body.whatsapp_text) && /36\.75\$/.test(r.body.whatsapp_text) && !/نوێ کرایەوە/.test(r.body.whatsapp_text), r.body.whatsapp_text)
    ok('cargo staff get what they need to reach the customer', r.body.customer?.whatsapp_phone==='+9647500000000' && r.body.customer.has_account===true && r.body.item.amount_usd===36.75 && r.body.notification.queued===true, JSON.stringify(r.body))
    ok('cargo it is in the activity log', logged('erbil_line_registered')[0]?.boxes===3 && logged('erbil_line_registered')[0].gc_code==='GC-1001' && logged('erbil_line_registered')[0].price==='typed', JSON.stringify(logged('erbil_line_registered'))) }
  goods(); r = await save('super_admin'); ok("cargo without a typed price the customer's own price is used", r.status===200 && sent().p_line.rate_usd_per_kg===1.25 && logged('erbil_line_registered')[0].price==='list', JSON.stringify(sent()))
  goods(); r = await save('admin', { item_type:'IHERB' }); ok('cargo else the price list', sent()?.p_line.rate_usd_per_kg===10, JSON.stringify(sent()))
  goods(); r = await save('admin', { item_type:'TOYS' }); ok('cargo a type without a price is saved without one', r.status===200 && sent().p_line.rate_usd_per_kg===null && logged('erbil_line_registered')[0].price===null, JSON.stringify(sent()))
  goods(); r = await save('admin', { weight_kg:'', boxes:2 })
  { const n = notices()[0]
    ok('cargo without a weight the customer hears of the cartons only', r.status===200 && sent().p_line.weight_kg===null && n?.kind==='cargo_erbil_cartons' && n.event_key===`cargo:${LINE}:erbil-cartons` && n.title==='کارتۆنەکانت گەیشتنە هەولێر' && !/kg|\$|IQD/.test(n.body), JSON.stringify([r, n])) }
  goods(); r = await save('admin', { gc_code:'', customer_label:' Walk-in ', boxes:0, pieces:7 })
  ok('cargo goods of a customer without a code', r.status===200 && sent().p_line.directory_customer_id===null && sent().p_line.gc_code===null && sent().p_line.customer_label==='Walk-in' && sent().p_codes.join()==='GCN-7F3A09C2-C001' && r.body.customer===null && !notices().length, JSON.stringify([r, sent()]))
  goods(a => ({ item:line(a, { billing_unit:'cbm', erbil_arrived_at:'x' }) })); fixtures.cargo_loads[3].status = 'arrived'; fixtures.cargo_loads[3].arrived_at = `${ago(2)}T09:00:00+00:00`
  r = await save('admin', { load_id:L4, item_type:'GENERAL', cbm:'1,25', weight_kg:300 })
  ok('cargo a sea line goes by CBM and the list of its route', r.status===200 && sent().p_line.cbm===1.25 && sent().p_line.weight_kg===300 && sent().p_line.rate_usd_per_kg===180 && /1\.25 CBM/.test(notices()[0].body), JSON.stringify([r, sent(), notices()]))
  goods(); r = await save('admin', { gc_code:'GC-9999' }, [photo()]); ok('cargo an unknown code -> 404 before anything is stored', r.status===404 && !sent() && !fixtures.__uploads.length, JSON.stringify(r))
  for (const [why, over] of [['no customer', { gc_code:'' }], ['a code that is not one', { gc_code:'ABC!' }], ['no type', { item_type:'' }], ['nothing counted', { boxes:0 }], ['1000 cartons', { boxes:1000 }], ['a zero weight', { weight_kg:0 }], ['a zero CBM', { cbm:'0' }],
    ['a goods day after the arrival', { dates:ago(1) }], ['no request id', { request:'' }], ['a bad line to add to', { add_to:'x' }]]) {
    goods(); r = await save('admin', over, [photo()]); ok(`cargo registering goods with ${why} is refused`, r.status===400 && !sent() && !fixtures.__uploads.length, JSON.stringify(r))
  }
  // The same customer and type is already on the load: ask, then add on purpose.
  goods(a => ({ exists:{ ...line(a), boxes:5, weight_kg:20 }, measured:true, locked:null })); r = await save('admin', {}, [photo()])
  ok('cargo an existing line is shown and nothing is kept', r.status===409 && r.body.code==='line_exists' && r.body.line.id===LINE && r.body.line.boxes===5 && r.body.line.weight_kg===20 && r.body.line.measured===true && r.body.line.locked===null
    && fixtures.__removed.length===1 && !notices().length && !logged('erbil_line_registered').length, JSON.stringify([r, fixtures.__removed]))
  goods(a => ({ item:line(a, { boxes:8, weight_kg:44.5, amount_usd:66.75 }) })); r = await save('admin', { add_to:LINE })
  ok('cargo an addition names its line and tells the customer the new total', r.status===200 && sent().p_add_to===LINE && notices()[0]?.event_key===`cargo:${LINE}:erbil:7f3a09c2` && notices()[0].title==='وردەکاریی کاڵاکەت لە کۆگای هەولێر نوێ کرایەوە' && /44\.5 kg/.test(notices()[0].body)
    && /نوێ کرایەوە/.test(r.body.whatsapp_text) && logged('erbil_line_registered')[0].added===true, JSON.stringify([r, notices()]))
  goods(a => ({ item:line(a), repeated:true })); r = await save('admin', {}, [photo()])
  ok('cargo a repeated save answers as before, drops the second photos and is logged once', r.status===200 && r.body.already===true && r.body.item.id===LINE && r.body.sticker_set.stickers.length===3 && fixtures.__removed.length===1 && !logged('erbil_line_registered').length
    && notices().every(n => n.event_key===`cargo:${LINE}:erbil`), JSON.stringify([r, notices()]))
  for (const [message, status, code] of [['gc_forbidden',403], ['cargo_load_closed',409,'load_closed'], ['cargo_load_not_arrived',409,'load_not_arrived'], ['cargo_register_invalid',400,'register_invalid'], ['cargo_register_weight',409,'register_weight'],
    ['cargo_register_changed',409,'line_changed'], ['cargo_already_delivered',409,'already_delivered'], ['cargo_goods_out',409,'goods_out']]) {
    goods(); fixtures.__rpcErrors = { cargo_erbil_register_line_v2:{ message } }; r = await save('admin', {}, [photo()])
    ok(`cargo ${message} is explained and the photo removed`, r.status===status && (!code || r.body.code===code) && fixtures.__removed.length===1 && !notices().length, JSON.stringify(r)); delete fixtures.__rpcErrors
  }
  goods(); fixtures.__uploadError = 'storage down'; r = await save('admin', {}, [photo()]); ok('cargo goods whose photo cannot be stored are not registered', r.status===502 && !sent(), JSON.stringify(r)); delete fixtures.__uploadError
  for (const [id, code] of [[L1,'load_not_arrived'], [L3,'load_closed']]) {
    goods(); r = await save('admin', { load_id:id }, [photo()]); ok(`cargo goods are not registered on this load (${code})`, r.status===409 && r.body.code===code && !sent() && !fixtures.__uploads.length, JSON.stringify(r))
  }
  goods(a => ({ item:line(a, { boxes:5, weight_kg:null, erbil_arrived_at:null }) })); r = await save('admin', { add_to:LINE, weight_kg:'' })
  ok('cargo an addition without a weight stays quiet until the line is weighed', r.status===200 && !notices().length && r.body.notification.queued===false && r.body.notification.linked===true, JSON.stringify([r, notices()]))
  goods(a => ({ item:line(a) })); r = await save('admin', { boxes:0, pieces:7 }); ok('cargo goods counted in pieces are told in pieces', r.status===200 && / 7 دانە/.test(notices()[0]?.body) && /دانە: 7/.test(r.body.whatsapp_text) && !/کارتۆن/.test(notices()[0].body + r.body.whatsapp_text), JSON.stringify([notices(), r.body.whatsapp_text]))
  // Courier labels scanned in Erbil: each parcel is one of the pieces and keeps its own number.
  const T1 = 'JT000000000101', T2 = 'JT000000000102', label = (code, over={}) => ({ code, carrier:'J&T', method:'barcode', ...over }), labels = (...codes) => JSON.stringify(codes.map(code => label(code)))
  const known = [{ code:T1, load_id:L1, load_code:'52', gc_code:'GC-1002', customer_label:'Sara', item_type:'SHEIN', received:false }]
  goods(); r = await save('admin', { boxes:'', pieces:2, labels:labels(' jt 0000000001\u0660\u0661 ', T2) })
  ok('cargo scanned parcels are registered and received in one save', r.status===200 && sent().p_codes.length===0 && sent().p_request===REQ && JSON.stringify(sent().p_labels)===JSON.stringify([label(T1), label(T2)]) && sent().p_line.pieces===2 && sent().p_line.boxes===0,
    JSON.stringify([r, sent()]))
  ok('cargo they need no stickers and are in the activity log', r.body.sticker_set.stickers.length===0 && logged('erbil_line_registered')[0]?.labels===2 && !JSON.stringify(logged('erbil_line_registered')).includes(T1), JSON.stringify([r.body.sticker_set, logged('erbil_line_registered')]))
  goods(); r = await save('admin', { boxes:2, pieces:3, labels:JSON.stringify([label(T1, { carrier:' A\u202Eramex ', method:'guess' })]) })
  ok('cargo cartons without a label get a sticker each', r.status===200 && sent().p_codes.join()==='GC-1001-7F3A09C2-C001,GC-1001-7F3A09C2-C002' && r.body.sticker_set.stickers.length===2 && sent().p_labels[0].carrier==='A ramex' && sent().p_labels[0].method==='manual', JSON.stringify([r, sent()]))
  goods(); r = await save('admin'); ok('cargo a save without labels names none', r.status===200 && sent().p_labels.length===0 && !('labels' in logged('erbil_line_registered')[0]), JSON.stringify(sent()))
  for (const [why, value, pieces] of [['that are not a list', '{"code":"JT000000000101"}'], ['that cannot be read', '[{'], ['without a number', '[{"code":""}]'], ['that are only text', '["JT000000000101"]'], ['with one number twice', labels(T1, 'jt000000000101')],
    ['with one of our stickers', labels('GC-340-7F3A09C2-C001')], ['with a customer code', labels('GC-340')], ['beyond the pieces', labels(T1, T2), 1], ['over 300', labels(...Array.from({ length:301 }, (_, i) => 'JT'+String(i).padStart(12,'0'))), 400]]) {
    goods(); r = await save('admin', { pieces:pieces ?? 2, labels:value }, [photo()]); ok(`cargo labels ${why} are refused`, r.status===400 && !sent() && !fixtures.__uploads.length, JSON.stringify(r))
  }
  goods(() => ({ taken:known })); r = await save('admin', { boxes:'', pieces:2, labels:labels(T1, T2) }, [photo()])
  ok('cargo a parcel that is already registered is named and nothing is kept', r.status===409 && r.body.code==='labels_taken' && r.body.taken[0].code===T1 && r.body.taken[0].load_code==='52' && r.body.taken.length===1
    && fixtures.__removed.length===1 && !notices().length && !logged('erbil_line_registered').length, JSON.stringify([r, fixtures.__removed]))
  goods(); fixtures.__rpcErrors = { cargo_erbil_register_line_v2:{ code:'23505', message:'duplicate key value' } }; fixtures.__rpcResults.cargo_erbil_labels_v1 = { taken:known, owners:[] }
  r = await save('admin', { boxes:'', pieces:2, labels:labels(T1, T2) }, [photo()])
  ok('cargo a parcel registered by someone else a moment before is named too', r.status===409 && r.body.code==='labels_taken' && r.body.taken[0].code===T1 && fixtures.__removed.length===1, JSON.stringify(r)); delete fixtures.__rpcErrors

  // Another customer announced one of them in advance. Staff see that name before the goods go to someone else.
  const announce = (...owners) => { goods(); fixtures.__rpcResults.cargo_erbil_labels_v1 = { taken:[], owners:owners.map(([code, gc_code]) => ({ code, gc_code })) } }
  const two = (...owner) => JSON.stringify([label(T1, owner[0] && { owner:owner[0] }), label(T2, owner[1] && { owner:owner[1] })]), take = (labels, over={}) => save('admin', { boxes:'', pieces:2, labels, ...over }, [photo()])
  announce([T1,'GC-1002'], [T2,'GC-1001']); r = await take(two())
  ok('cargo a parcel that another customer announced is asked about before anything is stored', r.status===409 && r.body.code==='labels_announced' && JSON.stringify(r.body.owners)===JSON.stringify([{ code:T1, gc_code:'GC-1002' }]) && !sent() && !fixtures.__uploads.length && !notices().length, JSON.stringify(r))
  for (const [why, labels] of [['someone else', two('GC-1003')], ['another parcel', two('', 'GC-1002')]]) {
    announce([T1,'GC-1002']); r = await take(labels); ok(`cargo the name staff saw has to be right, not that of ${why}`, r.status===409 && r.body.code==='labels_announced' && !sent(), JSON.stringify(r))
  }
  announce([T1,'GC-1002']); r = await take(two('GC-1002'))
  ok('cargo once staff saw the name, the goods go where staff say', r.status===200 && JSON.stringify(sent().p_labels)===JSON.stringify([label(T1), label(T2)]) && sent().p_line.gc_code==='GC-1001', JSON.stringify([r, sent()]))
  announce([T1,'GC-1002']); r = await take(two(), { gc_code:'', customer_label:'Walk-in' }); ok('cargo it is asked for a customer without a code as well', r.status===409 && r.body.code==='labels_announced' && !sent(), JSON.stringify(r))
  // Registered already: the save answers that, or repeats its first answer, without a question.
  announce([T1,'GC-1002']); Object.assign(fixtures.__rpcResults.cargo_erbil_labels_v1, { taken:known }); fixtures.__rpcResults.cargo_erbil_register_line_v2 = () => ({ taken:known }); r = await take(two())
  ok('cargo a registered parcel is named as registered, not as announced', r.status===409 && r.body.code==='labels_taken', JSON.stringify(r))
  goods(); delete fixtures.__rpcResults.cargo_erbil_labels_v1; r = await take(two()); ok('cargo without an answer about the labels nothing is registered', r.status===500 && !sent() && !fixtures.__uploads.length, JSON.stringify(r))

  // Before the save: which of the scanned parcels are known, and who announced one in advance.
  const asked = () => fixtures.__rpc.find(x => x.name==='cargo_erbil_labels_v1')?.args, check = (role, codes) => post(role, { action:'erbil_check_labels', data:{ codes } })
  const look = () => { reset(); fixtures.__rpcResults.cargo_erbil_labels_v1 = { taken:known, owners:[{ code:T2, gc_code:'GC-1001' }] } }
  for (const role of others) { look(); r = await check(role, [T1]); ok(`cargo looking up labels by ${role} -> 403`, r.status===403 && !asked() && !JSON.stringify(r.body).includes('Sara'), JSON.stringify(r)) }
  look(); r = await check('admin', ['jt 000000000101', T2, T1])
  ok('cargo an admin sees which scanned parcels are known and who announced the others', r.status===200 && asked().p_actor==='admin' && asked().p_codes.join()===`${T1},${T2}` && r.body.taken[0].load_code==='52' && r.body.owners[0].gc_code==='GC-1001', JSON.stringify([r, asked()]))
  for (const [why, codes] of [['nothing', []], ['no list', T1], ['our own sticker', ['GC-340-7F3A09C2-C001']], ['more than 300', Array.from({ length:301 }, (_, i) => 'JT'+String(i).padStart(12,'0'))]]) {
    look(); r = await check('admin', codes); ok(`cargo looking up ${why} is refused`, r.status===400 && !asked(), JSON.stringify(r))
  }
  goods(); r = await get('admin', `view=load&id=${L2}`); ok('cargo a load of the origin carries no Erbil facts', !('registered_in_erbil' in r.body.load), JSON.stringify(r.body.load))

  // A line removed in Erbil takes its arrival notices along; a line of the origin does not.
  const wiped = () => fixtures.__writes.filter(w => w.table==='customer_notifications' && w.op==='delete').length
  reset(); fixtures.cargo_load_items[0].registered_in_erbil = true; r = await post('admin', { action:'delete_item', data:{ id:IT1 } }); ok('cargo removing goods registered in Erbil removes their notices', r.status===200 && wiped()===1, JSON.stringify(fixtures.__writes))
  reset(); r = await post('admin', { action:'delete_item', data:{ id:IT1 } }); ok('cargo removing goods of the origin leaves the notices', r.status===200 && wiped()===0, JSON.stringify(fixtures.__writes))
  // Cartons entered in Erbil are not a receipt of the origin, even when the arrival is corrected to a later hour.
  reset(); fixtures.cargo_loads[1].registered_in_erbil = true
  fixtures.cargo_parcels = [{ created_at:new Date().toISOString() }, { load_id:L2, created_at:`${ago(1)}T08:00:00+00:00`, erbil_scanned_at:new Date().toISOString() }, { created_at:new Date().toISOString(), erbil_scanned_at:`${ago(2)}T09:00:00+00:00` }, { created_at:`${ago(1)}T09:00:00+00:00`, erbil_scanned_at:new Date().toISOString() }]
  fixtures.cargo_parcels = fixtures.cargo_parcels.map((p,i)=>({...p,id:'sticker-'+i,kind:'sticker',received_on:ago(i%2)}))
  r = await get('admin', 'view=dashboard'); ok('cargo the dashboard counts only cartons labelled in the origin', r.body.received[0].cartons===1 && r.body.received[1].cartons===1, JSON.stringify(r.body.received))
}

// auth and errors
r = await get('nobody', 'view=loads'); ok('cargo unknown user -> 403', r.status===403)
globalThis.__token=''; { const res = await h(new Request('https://x.test/cargo-loads',{ headers:{} })); ok('cargo no auth -> 401', res.status===401) }
reset(); fixtures.__dbError='cargo_loads'; r = await get('admin', `view=load&id=${L2}`); ok('cargo db error is masked', r.status===500 && r.body.error==='Internal server error' && !JSON.stringify(r.body).includes('secret_table'), JSON.stringify(r)); delete fixtures.__dbError
r = await get('admin', 'view=load&id=not-a-uuid'); ok('cargo malformed id -> 400', r.status===400)
r = await post('admin', { action:'nope' }); ok('cargo unknown action -> 400', r.status===400)
{ const res = await h(new Request('https://x.test/cargo-loads',{ method:'OPTIONS', headers:{ origin:'https://evil.test' } })); ok('cargo CORS does not echo foreign origins', res.headers.get('access-control-allow-origin')==='https://globall-cloud.pages.dev') }
delete fixtures.__rpcResults
delete fixtures.gc_erbil_receipt_lines
delete fixtures.gc_cargo_packing_rows
fixtures.customer_directory = savedDir
fixtures.staff = savedStaff
}

// ---- customer-self: the customer's own goods in Dubai → Erbil loads
{
  const warnings = []; const realWarn = console.warn; console.warn = (...args) => warnings.push(args.join(' '))
  const src = fs.readFileSync(path.join(ROOT, 'supabase/functions/customer-self/index.ts'), 'utf8')
  const js = ts.transpileModule(src, { compilerOptions:{ target:'ES2022', module:'ES2022' } }).outputText.replace(/from 'npm:@supabase\/supabase-js@2'/, `from '${STUB_URL}'`)
  const file = path.join(OUT, 'customer-self-cargo.mjs'); fs.writeFileSync(file, linkAssurance(js))
  const { customerCargoLines, customerCargoAccount, customerErbilNotice, cargoPhotoPage } = await import(`${pathToFileURL(file).href}?${Date.now()}`)
  const { createClient } = await import(STUB_URL)
  const svc = createClient('http://x', 'service-key')
  const shots = (stage, n) => Array.from({ length:n }, (_, i) => ({ path:`cargo/L1/${stage}/2026-12-01/p${i}.jpg`, at:'x' }))
  fixtures.cargo_loads = [{ id:'L1', load_code:'54', status:'arrived', fx_iqd_per_usd:1500, shipped_at:'2026-12-02T00:00:00Z' }, { id:'L2', load_code:'55', status:'receiving', fx_iqd_per_usd:1680 }]
  fixtures.cargo_load_items = [
    { id:'i1', load_id:'L1', directory_customer_id:'c1', gc_code:'GC-1005', item_type:'SHEIN', boxes:2, pieces:12, weight_kg:'14.20', rate_usd_per_kg:'1.50', amount_usd:'21.30', dubai_photos:shots('dubai', 10), erbil_photos:[...shots('erbil', 2), '../secret.jpg', { path:'/abs.jpg' }, { path:'receipts/other.jpg' }], erbil_arrived_at:'2026-12-09T00:00:00Z', payment_status:'partial', notes:'staff only note', delivery_driver:'Driver X', created_at:'2026-12-01' },
    { id:'i2', load_id:'L2', directory_customer_id:'c1', gc_code:'GC-1005', item_type:'IHERB', boxes:1, pieces:3, weight_kg:null, rate_usd_per_kg:'10', amount_usd:'0', dubai_photos:[], erbil_photos:[], created_at:'2026-12-05' },
    { id:'i3', load_id:'L1', directory_customer_id:'c2', gc_code:'GC-2000', item_type:'SHEIN', boxes:9, pieces:9, weight_kg:'5', rate_usd_per_kg:'1.5', created_at:'2026-12-01' },
    { id:'i4', load_id:'L1', directory_customer_id:'c1', item_type:'C.O.S', boxes:1, pieces:0, weight_kg:'2', rate_usd_per_kg:null, delivered_at:'2026-12-10T00:00:00Z', created_at:'2026-12-01' },
    { id:'i5', load_id:'L-gone', directory_customer_id:'c1', item_type:'SHEIN', boxes:1, created_at:'2026-12-01' },
  ]
  fixtures.__eqs = []; fixtures.__signed = []
  const testShots = shots('dubai',31);
  fixtures.cargo_load_items.push({id:'photo-line',load_id:'L1',directory_customer_id:'c1',dubai_photos:testShots,
    erbil_photos:shots('erbil',1),delivery_photos:shots('proof',3)})
  fixtures.__rpcResults={cargo_photo_waybills_v1:a=>a.p_item_id==='photo-line'?
    {[testShots[24].path]:{tracking:'JTE30000000125',booked:true},'cargo/L1/other.jpg':{tracking:'NEVER-SHARE'}}:{}}
  ok('a foreign line cannot sign a single image',await cargoPhotoPage(svc,'c2','photo-line',0)===null && !fixtures.__signed.length)
  const firstPhotos=await cargoPhotoPage(svc,'c1','photo-line',0),nextPhotos=await cargoPhotoPage(svc,'c1','photo-line',24)
  ok('signed goods pages keep all 32 private receipt images in order, excluding handover proof', firstPhotos.total===32&&firstPhotos.photos.length===24&&
     nextPhotos.photos.length===8&&nextPhotos.photos[7].stage==='erbil'&&fixtures.__signed.length===32&&
     !fixtures.__signed.some(p=>p.includes('/proof/')))
  ok('the exact photo and number stay paired without leaking unrelated metadata',nextPhotos.photos[0].tracking==='JTE30000000125'&&
     nextPhotos.photos[0].url.endsWith(testShots[24].path)&&!nextPhotos.photos[1].tracking&&!JSON.stringify(nextPhotos).includes('NEVER-SHARE'))
  ok('empty or stale gallery page unavailable',await cargoPhotoPage(svc,'c1','photo-line',48)===null)
  fixtures.cargo_load_items.pop();delete fixtures.__rpcResults;fixtures.__signed=[];fixtures.__eqs=[]
  const scope = [{id:'old',stage:'erbil',erbil_choice:'hold'},{id:'new',stage:'erbil'}]
  let called=0
  const combined={rpc:async (fn,a)=>{
    called++
    if(fn!=='gc_erbil_notice_v1'||a.p_user!=='u'||a.p_customer!=='c1')throw Error('scope')
    return {data:{item:'new',held:3,new:4,unit:'parcels',token:'a'.repeat(64),address:'private'}}
  }}
  ok('in-app preference and held + fresh goods gate the query', !(await customerErbilNotice(combined,'u','c1',scope,false)) &&
    !(await customerErbilNotice(combined,'u','c1',scope.slice(0,1),true)) && called===0)
  const n=await customerErbilNotice(combined,'u','c1',scope,true)
  ok('invitation includes only visible customer goods and counts',n?.held+n?.new===7&&!n?.address&&called===1)
  ok('a stale or failed notice never blocks the portal',!(await customerErbilNotice(combined,'u','c1',[scope[0],{stage:'erbil',id:'other'}],true)) &&
    !(await customerErbilNotice({},'u','c1',scope,true)))
  const progress = {}
  fixtures.__page = (table,range,page,count) => ({data:page.slice(0,1),count,error:null})
  let lines = await customerCargoLines(svc, 'c1', progress)
  delete fixtures.__page
  ok('a missing parent load flags an incomplete list and keeps the three valid lines',progress.total===4 && progress.unavailable===true && lines.length===3)
  ok('cargo lines are read by the customer directory id', fixtures.__eqs.some(e => e.table === 'cargo_load_items' && e.col === 'directory_customer_id' && e.val === 'c1'))
  ok('only the customer\'s own lines are returned', lines.map(l => l.id).join() === 'i1,i2,i4', JSON.stringify(lines.map(l => l.id)))
  const l1 = lines.find(l => l.id === 'i1'), l2 = lines.find(l => l.id === 'i2'), l4 = lines.find(l => l.id === 'i4')
  ok('a weighed, priced line shows $ and IQD at the load rate', l1.amount_usd === 21.3 && l1.amount_iqd === 31950 && l1.rate_usd_per_kg === 1.5 && l1.weight_kg === 14.2 && l1.fx_iqd_per_usd === 1500, JSON.stringify(l1))
  ok('a line with no weight shows no price yet', l2.amount_usd === null && l2.amount_iqd === null && l2.rate_usd_per_kg === null && l2.weight_kg === null)
  ok('a line with no rate shows no price', l4.amount_usd === null && l4.rate_usd_per_kg === null && l4.weight_kg === 2)
  ok('stage follows the goods: Erbil, Dubai, delivered', l1.stage === 'erbil' && l2.stage === 'dubai' && l4.stage === 'delivered')
  ok('load code and status come with each line', l1.load_code === '54' && l1.load_status === 'arrived' && l2.load_code === '55')
  ok('staff notes, driver and carrier data never reach the customer', lines.every(l => !('notes' in l) && !('delivery_driver' in l) && !('carrier_rates' in l) && !('directory_customer_id' in l)) && !JSON.stringify(lines).includes('staff only'))
  ok('photos are signed, newest first, at most 8 per stage', l1.dubai_photos.length === 8 && l1.dubai_photos[0].endsWith('/p9.jpg') && l1.dubai_photos.every(u => u.startsWith('https://signed.test/warehouse-receipts/cargo/')) && l1.dubai_photo_count === 10, JSON.stringify(l1.dubai_photos))
  ok('only cargo/ paths are signed; traversal and foreign paths are dropped', l1.erbil_photos.length === 2 && l1.erbil_photo_count === 2 && fixtures.__signed.every(p => p.startsWith('cargo/') && !p.includes('..')), JSON.stringify(fixtures.__signed))
  ok('old lines read as Dubai land, billed per kg', l1.origin === 'dubai' && l1.mode === 'land' && l1.billing_unit === 'kg' && l1.cbm === null, JSON.stringify(l1))
  fixtures.cargo_loads.push({ id:'L9', load_code:'CN-SEA-1', status:'arrived', origin:'china', mode:'sea', billing_unit:'cbm', fx_iqd_per_usd:1500 })
  fixtures.cargo_load_items = [{ id:'sea1', load_id:'L9', directory_customer_id:'c1', item_type:'GENERAL', boxes:10, weight_kg:'400', cbm:'1.5', billing_unit:'cbm', rate_usd_per_kg:'200', amount_usd:'300', dubai_photos:[], erbil_photos:[], erbil_arrived_at:'2026-12-10T00:00:00Z', created_at:'2026-12-05' }]
  lines = await customerCargoLines(svc, 'c1')
  ok('a China sea line shows its route and is priced per CBM', lines[0]?.origin === 'china' && lines[0].mode === 'sea' && lines[0].billing_unit === 'cbm' && lines[0].cbm === 1.5 && lines[0].amount_usd === 300 && lines[0].amount_iqd === 450000 && lines[0].rate_usd_per_kg === 200, JSON.stringify(lines[0]))
  fixtures.cargo_load_items = [{ id:'sea2', load_id:'L9', directory_customer_id:'c1', item_type:'GENERAL', boxes:10, weight_kg:'400', cbm:null, billing_unit:'cbm', rate_usd_per_kg:'200', amount_usd:'0', dubai_photos:[], erbil_photos:[], created_at:'2026-12-05' }]
  lines = await customerCargoLines(svc, 'c1')
  ok('a sea line without CBM shows no price yet, even when weighed', lines[0]?.amount_usd === null && lines[0].rate_usd_per_kg === null, JSON.stringify(lines[0]))
  fixtures.cargo_load_items = Array.from({ length:60 }, (_, i) => ({ id:'b' + i, load_id:'L1', directory_customer_id:'c1', item_type:'SHEIN', boxes:1, dubai_photos:shots('dubai', 8), erbil_photos:shots('erbil', 8), created_at:'2026-12-01' }))
  fixtures.__signed = []
  const allGoods = {}
  fixtures.__page = (table,range,page,count) => ({data:page.slice(0,11),count,error:null})
  lines = await customerCargoLines(svc, 'c1', allGoods)
  delete fixtures.__page
  ok('all customer lines survive a short REST cap', allGoods.total===60 && !allGoods.unavailable && new Set(lines.map(l=>l.id)).size===60)
  ok('photo signing stays within one budget even with many lines', fixtures.__signed.length === 320 && lines.length === 60 && lines.at(-1).dubai_photos.length === 0 && lines.at(-1).dubai_photo_count === 8, String(fixtures.__signed.length))
  fixtures.cargo_load_items = [{ id:'s1', load_id:'L1', directory_customer_id:'c1', item_type:'SHEIN', boxes:1, weight_kg:'1', rate_usd_per_kg:'2', dubai_photos:shots('dubai', 2), erbil_photos:[], created_at:'x' }]
  fixtures.__signError = 'storage down'
  lines = await customerCargoLines(svc, 'c1')
  ok('a signing failure keeps the lines, without photos', lines.length === 1 && lines[0].dubai_photos.length === 0 && lines[0].dubai_photo_count === 2 && lines[0].amount_usd === 2)
  delete fixtures.__signError
  fixtures.__dbError = 'cargo_load_items'
  const failure = {}
  lines = await customerCargoLines(svc, 'c1', failure)
  ok('the customer can distinguish an interrupted detail query from an empty list', failure.unavailable===true)
  ok('a cargo table failure returns an empty list instead of breaking the portal', Array.isArray(lines) && lines.length === 0)
  delete fixtures.__dbError
  fixtures.cargo_load_items = []
  ok('a customer with no lines gets an empty list', (await customerCargoLines(svc, 'c1')).length === 0)
  // cartons scanned in Erbil, delivery proof (the warnings checked at the end are kept aside)
  const earlierWarnings = warnings.splice(0)
  fixtures.cargo_load_items = [
    { id:'k1', load_id:'L1', directory_customer_id:'c1', item_type:'SHEIN', boxes:3, dubai_photos:[], erbil_photos:[], created_at:'2026-12-01' },
    { id:'k2', load_id:'L1', directory_customer_id:'c1', item_type:'IHERB', boxes:1, dubai_photos:[], erbil_photos:[], erbil_arrived_at:'2026-12-09T00:00:00Z', delivered_at:'2026-12-10T00:00:00Z', delivery_receiver:'Ali', delivery_driver:'Driver X', delivery_photos:shots('delivery', 2), created_at:'2026-12-01' },
    { id:'k3', load_id:'L1', directory_customer_id:'c1', item_type:'LAPTOP', boxes:2, dubai_photos:[], erbil_photos:[], created_at:'2026-12-01' },
  ]
  fixtures.gc_erbil_receipt_lines = [
    {id:'k1',load_id:'L1',directory_customer_id:'c1',expected:3,registered:3,scanned:2,delivered:0},
    {id:'k2',load_id:'L1',directory_customer_id:'c1',expected:1,registered:1,scanned:1,delivered:1},
    {id:'k3',load_id:'L1',directory_customer_id:'other',expected:2,registered:2,scanned:2,delivered:2},
  ]
  lines = await customerCargoLines(svc, 'c1')
  { const k1 = lines.find(l => l.id==='k1'), k2 = lines.find(l => l.id==='k2'), k3 = lines.find(l => l.id==='k3')
    ok('cargo portal shows n of N cartons in Erbil and calls a partly scanned line "in Erbil"', k1?.cartons.expected===3 && k1.cartons.in_erbil===2 && k1.cartons.labelled===3 && k1.stage==='erbil' && k3?.cartons.in_erbil===0 && k3.stage==='shipped', JSON.stringify([k1, k3]))
    ok('cargo portal shows the delivery photo and who received the goods, never the driver', k2?.delivery_photos.length===2 && k2.delivery_photo_count===2 && k2.delivery_receiver==='Ali' && k2.cartons.delivered===1 && !JSON.stringify(lines).includes('Driver X'), JSON.stringify(k2)) }
  {
    const receipt=fixtures.gc_erbil_receipt_lines[0],item=fixtures.cargo_load_items[0]
    const instruction={item_id:'k1',load_id:'L1',customer_id:'c1',mode:'pickup',warehouse_ready:true}
    const checkRelease=async(overrides={})=>{
      fixtures.gc_erbil_portal_release_v1=[{...instruction,...overrides}]
      return (await customerCargoLines(svc,'c1')).find(l=>l.id==='k1')
    }
    item.erbil_arrived_at='2026-12-12T00:00:00Z'
    ok('a pending carton always overrides a stale release', (await checkRelease()).warehouse_ready===false)
    receipt.scanned=3
    ok('current pickup with a verified scan and own instruction is ready', (await checkRelease()).warehouse_ready===true)
    ok('held, returned, assigned or incomplete instructions never assert availability',
      !(await checkRelease({mode:'hold'})).warehouse_ready && !(await checkRelease({transit:'returned'})).warehouse_ready &&
      !(await checkRelease({transit:'carrier'})).warehouse_ready && !(await checkRelease({warehouse_ready:false})).warehouse_ready)
    for(const bad of [{customer_id:'elsewhere'},{load_id:'L2'},{item_id:'unrelated'}]){
      const line=await checkRelease(bad)
      ok('mismatched release is ignored '+Object.keys(bad)[0],line.warehouse_ready===false && !line.erbil_choice)
    }
    receipt.scanned=4
    ok('clamping an extra scan cannot mark the load ready',(await checkRelease()).warehouse_ready===false)
    receipt.scanned=3
    fixtures.__dbError='gc_erbil_portal_release_v1'
    const unavailable=await checkRelease()
    ok('release read failed, cargo remains visible with no claim of readiness',unavailable.cartons.in_erbil===3 && unavailable.warehouse_ready===false && unavailable.erbil_instruction_unavailable===true)
    delete fixtures.__dbError
    delete fixtures.gc_erbil_portal_release_v1
    delete item.erbil_arrived_at
    receipt.scanned=2
  }
  fixtures.gc_erbil_receipt_lines[0]={...fixtures.gc_erbil_receipt_lines[0],physical_boxes:1,packed_parcels:7,packed_cartons:1,shared:0,
    tracking_numbers:['hidden'],sealed_by:'hidden'}
  const packedLine = (await customerCargoLines(svc,'c1')).find(l=>l.id==='k1')
  ok('customer sees one physical carton and seven parcels without staff or tracking metadata',packedLine.boxes===1 &&
    packedLine.packed_parcels===7 && packedLine.packed_cartons===1 && !packedLine.tracking_numbers && !packedLine.sealed_by)
  fixtures.gc_erbil_receipt_lines[0]={...fixtures.gc_erbil_receipt_lines[0],expected:20001,registered:20001,scanned:20000}
  lines = await customerCargoLines(svc, 'c1')
  ok('single customer uses full Erbil counters even beyond parcel pagination and ignores a mismatched owner',
    lines.find(l=>l.id==='k1')?.cartons.in_erbil===20000 && lines.find(l=>l.id==='k1')?.cartons.expected===20001 &&
    lines.find(l=>l.id==='k3')?.cartons.available===false,JSON.stringify(lines.map(l=>l.cartons)))
  fixtures.__dbError = 'gc_erbil_receipt_lines'
  lines = await customerCargoLines(svc, 'c1')
  ok('cargo portal lines still load when cartons cannot be read', lines.length===3 && lines.every(l => l.cartons.in_erbil===0), JSON.stringify(lines.map(l => l.cartons)))
  delete fixtures.__dbError
  delete fixtures.gc_erbil_receipt_lines
  warnings.length = 0
  // the customer's own balance and payments
  fixtures.cargo_customer_balances = [{ customer_key:'c1', lines:3, unpriced_lines:1, billed_usd:'120.50', paid_usd:'100', payments:1, due_usd:'20.50', last_payment_on:'2026-12-11' }, { customer_key:'c2', lines:1, billed_usd:'999', paid_usd:'0', due_usd:'999' }]
  fixtures.cargo_payments = [
    { id:'pay1', customer_key:'c1', load_id:'L1', currency:'IQD', amount:'168000', amount_usd:'100', method:'cash', received_on:'2026-12-11', voided_at:null, note:'staff note', created_by:'finance' },
    { id:'pay2', customer_key:'c1', load_id:null, currency:'USD', amount:'50', amount_usd:'50', method:'cash', received_on:'2026-12-10', voided_at:'2026-12-10T10:00:00Z', void_reason:'typo' },
    { id:'pay3', customer_key:'c2', load_id:null, currency:'USD', amount:'5', amount_usd:'5', method:'cash', received_on:'2026-12-10', voided_at:null },
  ]
  { const acc = await customerCargoAccount(svc, 'c1')
    ok('cargo portal account: billed, paid and due of this customer only', acc?.billed_usd===120.5 && acc.paid_usd===100 && acc.due_usd===20.5 && acc.unpriced_lines===1, JSON.stringify(acc))
    ok('cargo portal account lists live payments with the load, without staff notes or voided ones', acc.payments.length===1 && acc.payments[0].id==='pay1' && acc.payments[0].load_code==='54' && acc.payments[0].currency==='IQD' && !JSON.stringify(acc).includes('staff note') && !JSON.stringify(acc).includes('typo'), JSON.stringify(acc)) }
  {
    const original=fixtures.cargo_payments
    const owner='11111111-aaaa-4111-8111-000000000001',other='11111111-aaaa-4111-8111-000000000002'
    const advance={...original[0],customer_key:owner,directory_customer_id:owner,amount_usd:0.25,
      customer_label:'Same name',currency:'USD',amount:0.25,load_id:null,received_on:'2026-12-10'}
    fixtures.cargo_payments=Array.from({length:63},(_,i)=>({...advance,id:'unassigned-'+i}))
      .concat({...advance,id:'void',voided_at:'2026-12-12'}, {...advance,id:'unrelated',customer_key:other,directory_customer_id:other})
    fixtures.__page=(table,range,page,count)=>({data:page.slice(0,17),count,error:null})
    const credit=await customerCargoAccount(svc,owner)
    ok('a payment before the first item is a private credit, including every page without any void',credit?.lines===0 &&
      credit.due_usd===-15.75 && credit.payment_count===63 && credit.payments.length===60 &&
      credit.payments.every(p=>!p.directory_customer_id&&!p.customer_label&&p.id.startsWith('unassigned-')))
    fixtures.cargo_payments.push({...advance,id:'not-mine',directory_customer_id:other})
    ok('a receipt with a mismatched directory owner is never attached by name or key alone',
      (await customerCargoAccount(svc,owner))===undefined)
    fixtures.cargo_payments.pop()
    fixtures.cargo_load_items.push({id:'fresh',customer_key:owner})
    ok('a concurrent first item requires refreshing the balance', (await customerCargoAccount(svc,owner))===undefined)
    fixtures.cargo_load_items.pop()
    delete fixtures.__page
    fixtures.cargo_payments=original
    ok('only the two inconsistent credit reads report a warning', warnings.splice(0).length===2)
  }
  ok('cargo portal account is null for a customer without cargo', (await customerCargoAccount(svc, 'c9'))===null)
  fixtures.__dbError = 'cargo_payments'
  ok('a failed cargo account read cannot be mistaken for a customer with no cargo', (await customerCargoAccount(svc, 'c1'))===undefined && warnings.length===1 && !warnings[0].includes('[object Object]'), JSON.stringify(warnings))
  delete fixtures.__dbError
  {
    const savedRows = fixtures.cargo_payments, summary = fixtures.cargo_customer_balances[0]
    const original = {...summary}
    summary.due_usd = null
    ok('an incomplete balance is unavailable instead of zero', (await customerCargoAccount(svc, 'c1'))===undefined)
    Object.assign(summary, original, {payments:2})
    ok('a receipt count that changed during the read requires a new snapshot', (await customerCargoAccount(svc, 'c1'))===undefined)
    fixtures.cargo_payments = Array.from({length:64}, (_, i) => ({ ...savedRows[0],id:'test-pay-'+i,load_id:null,
      amount:1680, amount_usd:1, received_on:'2026-12-10' }))
    Object.assign(summary, {payments:64, paid_usd:64, due_usd:56.5})
    fixtures.__page = (table,range,page,count) => ({data:page.slice(0,17),count,error:null})
    const largeAccount = await customerCargoAccount(svc, 'c1')
    fixtures.__page = (table,range,page,count) => ({
      data:table==='cargo_payments'?(range[0]?[]:page.slice(0,17)):page, count, error:null
    })
    ok('a missing second receipt page never reports a complete balance', (await customerCargoAccount(svc,'c1'))===undefined)
    delete fixtures.__page
    ok('the portal distinguishes its latest 60 receipts from the full account and keeps the total', largeAccount?.payment_count===64 &&
      largeAccount?.payments.length===60 && largeAccount.paid_usd===64 && largeAccount.due_usd===56.5)
    fixtures.cargo_payments = savedRows
    Object.assign(summary, original)
    fixtures.__dbError = 'cargo_loads'
    ok('an interrupted payment load lookup requests retry', (await customerCargoAccount(svc, 'c1'))===undefined)
    delete fixtures.__dbError
  }
  warnings.splice(0, warnings.length, ...earlierWarnings)
  const selfSrc = src
  ok('customer-self returns the cargo account in the portal payload', /cargo_account:cargoAccount/.test(selfSrc) && /customerCargoAccount\(service,String\(customer\.id\)\)/.test(selfSrc))
  ok('customer-self returns cargo_lines with completeness in the portal payload', /cargo_lines:cargoLines/.test(selfSrc) && /customerCargoLines\(service,String\(customer\.id\),cargoProgress\)/.test(selfSrc) && /cargo_lines_unavailable:!!cargoProgress.unavailable/.test(selfSrc))
  console.warn = realWarn
  ok('cargo failures are logged by message, not as [object Object]', warnings.length === 2 && warnings.every(w => !w.includes('[object Object]')) && warnings.some(w => w.includes('storage down')), JSON.stringify(warnings))
}

// ---- customer-self: pre-alerts (courier tracking numbers registered ahead of the parcels)
{
  const warnings = []; const realWarn = console.warn; console.warn = (...args) => warnings.push(args.join(' '))
  const cs = await load('customer-self')
  const src = fs.readFileSync(path.join(ROOT, 'supabase/functions/customer-self/index.ts'), 'utf8')
  const js = ts.transpileModule(src, { compilerOptions:{ target:'ES2022', module:'ES2022' } }).outputText.replace(/from 'npm:@supabase\/supabase-js@2'/, `from '${STUB_URL}'`)
  const file = path.join(OUT, 'customer-self-prealerts.mjs'); fs.writeFileSync(file, linkAssurance(js))
  const { prealertTracking, prealertNumbers, prealertNote, customerPrealerts } = await import(`${pathToFileURL(file).href}?${Date.now()}`)
  ok('pre-alert numbers: spaces dropped, upper case', prealertTracking(' jt 1234 5678 ') === 'JT12345678')
  ok('pre-alert numbers: Arabic-Indic and Persian digits become 0-9', prealertTracking('٣٧٠٠١٢٣٤') === '37001234' && prealertTracking('SH۱۲۳۴۵') === 'SH12345')
  ok('pre-alert numbers: invisible direction marks from chat apps are dropped', prealertTracking('‏JT1234‎﻿') === 'JT1234' && prealertTracking('‮AB12‬') === 'AB12')
  ok('pre-alert numbers: full-width letters are folded', prealertTracking('ＪＴ１２３４') === 'JT1234')
  ok('pre-alert numbers: non-text is empty', prealertTracking(42) === '' && prealertTracking(null) === '')
  ok('pre-alert list: lines, commas and Arabic commas split; repeats dropped', JSON.stringify(prealertNumbers('jt1234\r\nJT 1234, sh5678;am9999،  \n\n')) === '["JT1234","SH5678","AM9999"]', JSON.stringify(prealertNumbers('jt1234\r\nJT 1234, sh5678;am9999،  \n\n')))
  ok('pre-alert list: arrays work and anything else is empty', JSON.stringify(prealertNumbers(['a1234', 'A1234', 7, ''])) === '["A1234"]' && prealertNumbers({}).length === 0 && prealertNumbers(Array(900).fill(0).map((_, i) => 'X' + i)).length === 500)
  ok('pre-alert note: one clean line, no control or override characters, at most 200', prealertNote('  shein\n\tdress ‮ evil\u0000 ') === 'shein dress evil' && prealertNote('x'.repeat(500)).length === 200 && prealertNote(5) === '')

  const savedDir = fixtures.customer_directory
  fixtures.customer_directory = [
    { id:'c1', gc_code:'GC-1005', name:'Customer One', auth_user_id:'cust1', is_active:true },
    { id:'c2', gc_code:'GC-2000', name:'Customer Two', auth_user_id:'cust2', is_active:true },
    { id:'c3', gc_code:'GC-3000', name:'Old', auth_user_id:'cust3', is_active:false },
  ]
  fixtures.cargo_loads = [{ id:'L1', load_code:'54', status:'shipped' }]
  fixtures.cargo_prealerts = [
    { id:'p-wait', directory_customer_id:'c1', tracking_number:'JT1111', origin:'dubai', description:'shein', expected_boxes:2, status:'waiting', created_at:'2026-12-12', created_by_user:'cust1' },
    { id:'p-recv', directory_customer_id:'c1', tracking_number:'JT2222', origin:'china', status:'received', load_id:'L1', item_id:'i1', parcel_id:'pc1', received_at:'2026-12-11', created_at:'2026-12-10', created_by_staff:'staff-secret-id' },
    { id:'p-gone', directory_customer_id:'c1', tracking_number:'JT3333', origin:'dubai', status:'cancelled', cancelled_at:'2026-12-09', created_at:'2026-12-09' },
    { id:'p-other', directory_customer_id:'c2', tracking_number:'JT4444', origin:'dubai', status:'waiting', created_at:'2026-12-12' },
    { id:'p-odd', directory_customer_id:'c1', tracking_number:'JT5555', origin:'mars', status:'waiting', load_id:'L1', item_id:'i9', created_at:'2026-12-08' },
  ]
  const svc = (await import(STUB_URL)).createClient('http://x', 'service-key')
  let list = await customerPrealerts(svc, 'c1')
  ok('pre-alert list: the customer\'s waiting and received numbers only, never cancelled or someone else\'s', list.map(p => p.id).sort().join() === 'p-odd,p-recv,p-wait', JSON.stringify(list.map(p => p.id)))
  { const recv = list.find(p => p.id === 'p-recv'), wait = list.find(p => p.id === 'p-wait'), odd = list.find(p => p.id === 'p-odd')
    ok('pre-alert list: a received number shows its load code, date and line', recv.status === 'received' && recv.load_code === '54' && recv.load_status === 'shipped' && recv.item_id === 'i1' && recv.received_at === '2026-12-11' && recv.origin === 'china', JSON.stringify(recv))
    ok('pre-alert list: who on the staff added it is never shown', recv.added_by === 'staff' && wait.added_by === 'customer' && !JSON.stringify(list).includes('staff-secret-id') && !('parcel_id' in recv) && !('created_by_user' in wait), JSON.stringify(list))
    ok('pre-alert list: a waiting number carries no load and an unknown origin reads Dubai', wait.load_code === null && wait.item_id === null && odd.load_code === null && odd.item_id === null && odd.origin === 'dubai', JSON.stringify([wait, odd])) }
  fixtures.__dbError = 'cargo_prealerts'
  list = await customerPrealerts(svc, 'c1')
  ok('pre-alert list: a database failure gives an empty list and a message-only log', Array.isArray(list) && list.length === 0 && warnings.some(w => w.includes('pre-alerts unavailable') && !w.includes('[object Object]')), JSON.stringify(warnings))
  delete fixtures.__dbError

  {
    const IT1='44444444-4444-4444-8444-444444444444'
    const line=(action,data)=>call(cs,'cust1','customer-self',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,data})})
    {
      const quote={origin_key:'dubai',dest_key:'Erbil',transport_mode:'land',weight_kg:2,
        service_level:'standard',request_type:'shipment',cargo_country:'dubai',cargo_description:'Sample clothing'}
      const key='99999999-9999-4999-8999-000000000013'
      const submit=(patch={})=>line('request_quote',{...quote,submission_id:key,...patch})
      const saved=fixtures.quote_requests
      const result=await submit()
      const data=fixtures.__writes.filter(x=>x.table==='quote_requests').at(-1)?.v
      ok('new customer shipment keeps the authenticated account and retry identity',result.status===201 &&
        data?.customer_user_id==='cust1'&&data.submission_id===key&&data.submission_hash?.length===64)
      fixtures.quote_requests=[{...data,id:'same-request'}]
      fixtures.__insertErrors={quote_requests:Array.from({length:3},()=>({code:'23505'}))}
      const same=await submit()
      ok('a lost quote response returns just the existing reference',same.status===200&&same.body.replayed===true&&
        same.body.request?.id==='same-request'&&!JSON.stringify(same.body).includes('submission_hash'))
      const changed=await submit({weight_kg:3})
      ok('changed details with the same key are rejected',changed.status===409&&changed.body.code==='request_changed')
      fixtures.quote_requests[0].customer_user_id='cust2'
      const different=await submit()
      ok('a replay cannot retrieve another customer request',different.status===409&&!JSON.stringify(different.body).includes('same-request'))
      ok('malformed submission reference is rejected',(await submit({submission_id:'bad'})).status===400)
      for (const patch of [{items_count:1.4},{items_count:0},{items_count:1000001},{volume_cbm:100001},{weight_kg:50001}])
        ok('invalid optional quantities cannot disappear on save '+JSON.stringify(patch),(await submit(patch)).status===400)
      ok('old clients can still submit without a reference',(await line('request_quote',quote)).status===201)
      fixtures.quote_requests=saved
      delete fixtures.__insertErrors
    }
    {
      const ask=(patch={},actor='cust1')=>call(cs,actor,'customer-self',{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({action:'parcel_gallery',data:{mode:'all',find:'',skip:0,...patch}})})
      const path='cargo/'+IT1+'/dubai/2026-12-15/label.jpg'
      const row={load_id:IT1,load_code:'D-1',item_type:'SHEIN',state:'pending',tracking:'JTE-1900001',
        kind:'carrier',path,stage:'origin',created_by:'not-public',id:'private'}
      const page={all:1,pending:1,scanned:0,delivered:0,photos:2,matches:1,rows:[row]}
      fixtures.__rpc=[]; fixtures.__signed=[]
      fixtures.__rpcResults={gc_customer_parcels_v1:page}
      for(const patch of [{customer:'c2'},{path},{p_user:'cust2'},{mode:'other'},{find:'%'},{skip:23},{skip:-24},{skip:'24'}])
        ok('parcel gallery rejects untrusted scope, path, mode or page', (await ask(patch)).status===400)
      ok('inactive account cannot list private photos', (await ask({},'cust3')).status===403 && !fixtures.__rpc.length && !fixtures.__signed.length)
      const reply=await ask(), args=fixtures.__rpc.at(-1)?.args
      ok('only verified identity and page reach the parcel report',reply.status===200 && reply.body.customer==='c1'
        && args?.p_user==='cust1' && args.p_customer==='c1' && args.p_skip===0 && args.p_find==='' && args.p_mode==='all')
      ok('private gallery signs by page with only the fields for the customer',reply.body.rows?.[0]?.url.endsWith(path)
        && !/not-public|private|"path"|load_id/.test(JSON.stringify(reply.body)) && fixtures.__signed.join()===path)
      fixtures.__signError='offline'
      const unsigned=await ask()
      ok('signing outage keeps the label and count for retry without revealing storage paths',
        unsigned.status===200 && unsigned.body.rows[0].tracking===row.tracking && !unsigned.body.rows[0].url && !JSON.stringify(unsigned.body).includes('label.jpg'))
      delete fixtures.__signError
      fixtures.__signed=[]
      for(const invalid of [{...page,pending:0},{...page,rows:[]},{...page,rows:[{...row,path:'cargo/x/file.jpg'}]},
        {...page,rows:[{...row,path:'cargo/'+IT1+'/../file.jpg'}]},{...page,rows:[{...row,state:'untrusted'}]}]){
        fixtures.__rpcResults.gc_customer_parcels_v1=invalid
        ok('broken parcel response never signs a path or shows zero totals', (await ask()).status===503 && !fixtures.__signed.length)
      }
      fixtures.__rpcResults.gc_customer_parcels_v1=null
      ok('ownership conflict does not become an empty account',(await ask()).status===409 && !fixtures.__signed.length)
      delete fixtures.__rpcResults
    }
    const input={item:IT1,customer:'c2',p_user:'cust2',skip:40}
    fixtures.__rpc=[]
    fixtures.__rpcResults={gc_customer_journey_v1:a=>({rows:[],item:a.p_item}),gc_receipt_request_v1:a=>a.p_issue?
      {pin:'01010101',lifetime:600,expires_at:'2026-12-20T22:00:00Z',digest:'never'}:{cancelled:true}}
    let result=await line('parcel_journey',input)
    ok('journey uses session, directory and page only',result.body.journey?.item===IT1&&fixtures.__rpc.at(-1)?.args.p_user==='cust1'&&fixtures.__rpc.at(-1).args.p_customer==='c1'&&fixtures.__rpc.at(-1).args.p_skip===40,JSON.stringify(result))
    result=await line('receipt_code',input)
    ok('only customer can issue a scoped receipt code',result.body.pin==='01010101'&&!result.body.digest&&fixtures.__rpc.at(-1).args.p_user==='cust1'&&fixtures.__rpc.at(-1).args.p_issue)
    result=await line('receipt_cancel',input)
    ok('cancellation has no secret',result.body.cancelled&&!result.body.pin&&fixtures.__rpc.at(-1).args.p_issue===false)
    result=await line('parcel_journey',{...input,skip:-1})
    ok('invalid journey pages rejected',result.status===400)
    result=await line('receipt_code',{item:'guess'})
    ok('invalid line cannot create codes',result.status===400)
    fixtures.__rpcResults.gc_delivery_preferences_v1=a=>({version:'new',addresses:{},enabled:!!a.p_value?.enabled})
    result=await line('delivery_preferences',{customer:'c2',value:null})
    ok('stale profile cannot retrieve addresses',result.status===409)
    result=await line('delivery_preferences',{customer:'c1',value:null,p_user:'cust2'})
    ok('address requests reject scope injection',result.status===400)
    result=await line('delivery_preferences',{customer:'c1',value:{op:'notice',version:'new',enabled:true}})
    ok('delivery preferences require the linked directory and session',result.body.preferences?.enabled===true&&
      fixtures.__rpc.at(-1)?.args.p_user==='cust1'&&fixtures.__rpc.at(-1).args.p_customer==='c1')
    result=await line('delivery_preferences',{customer:'c1',value:null})
    ok('reading the book cannot create a setting',result.status===200&&fixtures.__rpc.at(-1).args.p_value===null)
    fixtures.__rpcResults.gc_erbil_choice_v2=a=>a.p_key?{saved:a.p_key}:{available:true,item:a.p_item}
    result=await line('erbil_choice',{...input,p_actor:IT1,key:IT1,value:{mode:'hold'}})
    const read=fixtures.__rpc.at(-1).args
    ok('Erbil requests cannot spoof the logged-in customer or turn a read into a write',result.status===200&&read.p_user==='cust1'&&
      read.p_customer==='c1'&&read.p_key===null&&read.p_actor===null&&read.p_value===null)
    result=await line('erbil_request',{...input,key:IT1,value:{source:'office',confirmed:true,mode:'hold'}})
    const write=fixtures.__rpc.at(-1).args
    ok('Erbil requests bind portal origin',result.body.saved===IT1&&write.p_actor===null&&write.p_value.source==='portal')
    result=await line('erbil_request',{...input,key:IT1,value:{confirmed:false}})
    ok('Erbil requests require a confirmed instruction',result.status===400)
  }
  const add = (who, data) => call(cs, who, 'customer-self', { method:'POST', headers:{ 'content-type':'application/json' }, body: JSON.stringify({ action:'prealert_add', data }) })
  const cancel = (who, id) => call(cs, who, 'customer-self', { method:'POST', headers:{ 'content-type':'application/json' }, body: JSON.stringify({ action:'prealert_cancel', data:{ id } }) })
  fixtures.__rpc = []
  fixtures.__rpcResults = { cargo_prealert_add: (args) => args.p_trackings.map((t, i) => ({ tracking_number:t, result:['added', 'taken', 'exists', 'received', 'strange'][i % 5], prealert_id:'id-' + t })) }
  let r = await add('cust1', { tracking_numbers:'jt 9001\n٩٠٠٢\nJT9001\nsh9003, am9004;x9005', description:' shein\norder ', expected_boxes:'3' })
  const sent = fixtures.__rpc.at(-1)
  ok('pre-alert add: the database gets this customer, the signed-in user and clean unique numbers', r.status === 200 && sent?.name === 'cargo_prealert_add' && sent.args.p_customer_id === 'c1' && sent.args.p_user_id === 'cust1' && sent.args.p_staff_id === null && JSON.stringify(sent.args.p_trackings) === '["JT9001","9002","SH9003","AM9004","X9005"]', JSON.stringify({ r, sent }))
  ok('pre-alert add: Dubai by default, the note on one line, boxes as a number', sent.args.p_origin === 'dubai' && sent.args.p_description === 'shein order' && sent.args.p_expected_boxes === 3, JSON.stringify(sent.args))
  ok('pre-alert add: each number\'s result comes back with a summary', r.body.results.length === 5 && JSON.stringify(r.body.summary) === '{"added":1,"exists":1,"received":1,"taken":1,"invalid":1}', JSON.stringify(r.body))
  ok('pre-alert add: a number someone else holds reveals nothing, not even an id', (() => { const t = r.body.results.find(x => x.result === 'taken'); const bad = r.body.results.find(x => x.result === 'invalid'); return t && !('id' in t) && bad && !('id' in bad) && r.body.results.find(x => x.result === 'added').id === 'id-JT9001' })(), JSON.stringify(r.body.results))
  ok('pre-alert add: the refreshed list comes back with the answer', Array.isArray(r.body.prealerts) && r.body.prealerts.length === 3)
  fixtures.__rpc = []
  r = await add('cust1', { tracking_numbers:['A1234'], origin:'China', description:'', expected_boxes:null })
  ok('pre-alert add: origin is read case-insensitively; an empty note and no boxes are sent as null', r.status === 200 && fixtures.__rpc[0]?.args.p_origin === 'china' && fixtures.__rpc[0].args.p_description === null && fixtures.__rpc[0].args.p_expected_boxes === null, JSON.stringify(fixtures.__rpc))
  fixtures.__rpc = []
  for (const [label, data, code] of [
    ['an unknown origin', { tracking_numbers:['A1234'], origin:'mars' }, 'prealert_origin'],
    ['no numbers', { tracking_numbers:'  \n , ' }, 'prealert_count'],
    ['more than 50 numbers', { tracking_numbers:Array.from({ length:51 }, (_, i) => 'NUM' + (1000 + i)) }, 'prealert_count'],
    ['zero boxes', { tracking_numbers:['A1234'], expected_boxes:0 }, 'prealert_boxes'],
    ['half a box', { tracking_numbers:['A1234'], expected_boxes:1.5 }, 'prealert_boxes'],
    ['boxes as words', { tracking_numbers:['A1234'], expected_boxes:'many' }, 'prealert_boxes'],
    ['too many boxes', { tracking_numbers:['A1234'], expected_boxes:10000 }, 'prealert_boxes'],
  ]) { r = await add('cust1', data); ok(`pre-alert add refuses ${label} with 400 before the database`, r.status === 400 && r.body.code === code, JSON.stringify(r)) }
  ok('pre-alert add: refused requests never reach the database', fixtures.__rpc.length === 0, JSON.stringify(fixtures.__rpc))
  r = await add('cust1', { tracking_numbers:Array.from({ length:50 }, (_, i) => 'NUM' + (1000 + i)) })
  ok('pre-alert add: exactly 50 numbers are accepted', r.status === 200 && fixtures.__rpc.at(-1).args.p_trackings.length === 50)
  delete fixtures.__rpcResults
  for (const [message, status, code] of [['cargo_prealert_limit', 409, 'prealert_limit'], ['cargo_prealert_count', 400, 'prealert_count'], ['cargo_prealert_origin', 400, 'prealert_origin'], ['cargo_prealert_customer', 403, 'prealert_customer']]) {
    fixtures.__rpcError = message
    r = await add('cust1', { tracking_numbers:['A1234'] })
    ok(`pre-alert add: ${message} becomes ${status} with a Kurdish message`, r.status === status && r.body.code === code && /[؀-ۿ]/.test(r.body.error) && !r.body.error.includes('cargo_'), JSON.stringify(r))
  }
  fixtures.__rpcError = 'relation "secret_table" does not exist'
  r = await add('cust1', { tracking_numbers:['A1234'] })
  ok('pre-alert add: other database errors stay a generic 500', r.status === 500 && !JSON.stringify(r.body).includes('secret_table'), JSON.stringify(r))
  delete fixtures.__rpcError
  r = await add('cust3', { tracking_numbers:['A1234'] })
  ok('pre-alert add: an inactive customer is refused', r.status === 403, JSON.stringify(r))
  r = await add('stranger', { tracking_numbers:['A1234'] })
  ok('pre-alert add: a user with no customer record is refused', r.status === 403, JSON.stringify(r))

  fixtures.__writes = []; fixtures.__eqs = []
  r = await cancel('cust1', 'not-an-id')
  ok('pre-alert cancel: a malformed id is refused', r.status === 400 && fixtures.__writes.length === 0, JSON.stringify(r))
  const W = 'aaaaaaaa-0000-4000-8000-000000000001', R = 'aaaaaaaa-0000-4000-8000-000000000002', O = 'aaaaaaaa-0000-4000-8000-000000000003'
  fixtures.cargo_prealerts = [
    { id:W, directory_customer_id:'c1', tracking_number:'JT1111', status:'waiting', created_at:'x' },
    { id:R, directory_customer_id:'c1', tracking_number:'JT2222', status:'received', received_at:'x', created_at:'x' },
    { id:O, directory_customer_id:'c2', tracking_number:'JT4444', status:'waiting', created_at:'x' },
  ]
  r = await cancel('cust1', W)
  const upd = fixtures.__writes.find(w => w.table === 'cargo_prealerts' && w.op === 'update')
  const scoped = ['id', 'directory_customer_id', 'status'].every(col => fixtures.__eqs.some(e => e.table === 'cargo_prealerts' && e.col === col))
  ok('pre-alert cancel: the customer\'s own waiting number is cancelled with a time', r.status === 200 && r.body.id === W && upd?.v.status === 'cancelled' && typeof upd.v.cancelled_at === 'string' && scoped, JSON.stringify({ r, upd }))
  { const updateFilters = fixtures.__eqs.filter(e => e.table === 'cargo_prealerts').slice(0, 3).map(e => `${e.col}=${e.val}`).join()
    ok('pre-alert cancel: the update itself is limited to this id, this customer and waiting numbers', updateFilters === `id=${W},directory_customer_id=c1,status=waiting`, updateFilters) }
  r = await cancel('cust1', R)
  ok('pre-alert cancel: a number already received cannot be cancelled', r.status === 409 && r.body.code === 'prealert_not_waiting', JSON.stringify(r))
  r = await cancel('cust1', O)
  ok('pre-alert cancel: another customer\'s number is not found', r.status === 409 && r.body.code === 'prealert_not_waiting', JSON.stringify(r))

  fixtures.cargo_prealerts = [{ id:W, directory_customer_id:'c1', tracking_number:'JT1111', status:'waiting', created_at:'x' }, { id:O, directory_customer_id:'c2', tracking_number:'JT4444', status:'waiting', created_at:'x' }]
  r = await call(cs, 'cust1', 'customer-self')
  ok('portal payload carries the customer\'s pre-alerts', r.status === 200 && Array.isArray(r.body.prealerts) && r.body.prealerts.map(p => p.id).join() === W, JSON.stringify(r.body?.prealerts ?? r))
  fixtures.__dbError = 'cargo_prealerts'
  r = await call(cs, 'cust1', 'customer-self')
  ok('portal payload still loads when pre-alerts cannot be read', r.status === 200 && Array.isArray(r.body.prealerts) && r.body.prealerts.length === 0, JSON.stringify(r))
  delete fixtures.__dbError
  fixtures.customer_directory = savedDir
  fixtures.__writes = []; fixtures.__eqs = []; fixtures.__rpc = []
  console.warn = realWarn
}

// ---- customer-self and account-self-password: the customer's own details and password.
// Both have the customer's token only. Auth is asked directly with it; nobody could save anything before.
{
  const realFetch = globalThis.fetch, realError = console.error, savedDir = fixtures.customer_directory
  const asked = [], GC_LOGIN = 'gc-700@customers.globall-cloud.internal'
  let answer = [200, { id:'cust1' }]
  globalThis.fetch = async (url, init = {}) => {
    asked.push({ url:String(url), method:init.method, key:new Headers(init.headers).get('apikey'), token:new Headers(init.headers).get('authorization'), body:JSON.parse(init.body) })
    return new Response(JSON.stringify(answer[1]), { status:answer[0], headers:{ 'content-type':'application/json' } })
  }
  console.error = () => {}
  const cs = await load('customer-self'), pw = await load('account-self-password')
  const post = (h, name, body) => call(h, 'cust1', name, { method:'POST', headers:{ 'content-type':'application/json' }, body:JSON.stringify(body) })
  const reset = (row = {}, login = {}) => {
    asked.length = 0; answer = [200, { id:'cust1' }]; fixtures.__writes = []; fixtures.__authAdmin = []; fixtures.__rpc = []
    delete fixtures.__authAdminError; delete fixtures.__authAdminErrors
    fixtures.__me = { email:GC_LOGIN, ...login }
    fixtures.customer_directory = [{ id:'c1', code:'GC-700', gc_code:'GC-700', name:'Shilan', phone:null, phone2:null, email:null, preferred_language:'ckb', auth_user_id:'cust1', is_active:true, ...row }]
  }
  const mine = (data) => post(cs, 'customer-self', { action:'update_profile', data:{ full_name:'Shilan', phone:'', email:'', language:'ckb', ...data } })
  const saved = () => fixtures.__writes.filter(w => w.table === 'customer_directory' && w.op === 'update').map(w => w.v)

  reset()
  let r = await mine({ full_name:'Shilan Omar', phone:'0750 111 2222', language:'ar' })
  let [v = {}] = saved()
  ok('my details: name, number and language are saved', r.status === 200 && r.body.ok === true && r.body.email_confirmation_required === false
    && v.name === 'Shilan Omar' && v.phone === '+9647501112222' && v.preferred_language === 'ar' && !('email' in v) && saved().length === 1, JSON.stringify([r, v]))
  ok('my details: a login that is only a GC code is not changed in Auth', asked.length === 0, JSON.stringify(asked))
  { const copies = fixtures.__authAdmin.filter(a => a.op === 'update')
    ok('my details: the login keeps a copy of the name and the language, nothing else', copies.length === 1 && copies[0].id === 'cust1'
      && JSON.stringify(copies[0].attrs) === '{"user_metadata":{"full_name":"Shilan Omar","preferred_language":"ar"}}', JSON.stringify(copies)) }

  reset(); fixtures.__authAdminErrors = [{ message:'temporarily unavailable' }]
  r = await mine({ full_name:'Shilan Omar' })
  ok('my details: saved even when the copy in the login cannot be written', r.status === 200 && saved()[0]?.name === 'Shilan Omar', JSON.stringify(r))

  reset()
  r = await mine({ email:' Shilan@Example.com ' })
  ok('my details: a contact address is saved at once for somebody who signs in with the GC code', r.status === 200 && saved()[0]?.email === 'shilan@example.com'
    && r.body.email_confirmation_required === false && asked.length === 0, JSON.stringify([r, saved()]))
  reset()
  r = await mine({ email:GC_LOGIN.toUpperCase() })
  ok('my details: the internal login address is never saved as a contact address', r.status === 200 && !saved()[0]?.email, JSON.stringify([r, saved()]))

  for (const [what, patch, field] of [['an incomplete number',{ phone:'0750 111' },'profile_phone'],['an incomplete address',{ email:'shilan@example' },'profile_email']]) {
    reset()
    r = await mine(patch)
    ok('my details: ' + what + ' is refused at its field and nothing is saved', r.status === 400 && r.body.code === field && !saved().length && !fixtures.__authAdmin.length && !asked.length, JSON.stringify(r))
  }
  for (const [what, row, login, shown] of [['in the directory',{ phone:'0750-OLD-12' },{},'0750-OLD-12'],['as the second number',{ phone2:'111 222' },{},'111 222'],['in the login only',{},{ phone:'9647500000009' },'9647500000009']]) {
    reset(row, login)
    r = await mine({ phone:shown, full_name:'Shilan Omar' })
    ok('my details: a number that was there before (' + what + ') stays as it is', r.status === 200 && saved()[0]?.name === 'Shilan Omar' && !('phone' in saved()[0]), JSON.stringify([r, saved()]))
  }
  reset({ phone:'+9647501112222', email:'old@example.com' })
  r = await mine({ phone:'', email:'' })
  ok('my details: a number and an address can be taken out', r.status === 200 && saved()[0]?.phone === null && saved()[0]?.email === null, JSON.stringify([r, saved()]))

  // Somebody who signs in with an own address: Auth confirms the new one by mail.
  reset({}, { email:'old@example.com' })
  r = await mine({ email:'new@example.com' })
  ok('my details: a new sign-in address is asked of Auth with the customer\'s own token', r.status === 200 && r.body.email_confirmation_required === true && asked.length === 1
    && asked[0].method === 'PUT' && /\/auth\/v1\/user$/.test(asked[0].url) && asked[0].key === 'anon-key' && asked[0].token === 'Bearer cust1'
    && JSON.stringify(asked[0].body) === '{"email":"new@example.com"}' && saved()[0]?.email === 'new@example.com', JSON.stringify([r, asked]))
  reset({}, { email:'old@example.com' })
  r = await mine({ email:'old@example.com', full_name:'Shilan Omar' })
  ok('my details: the same sign-in address is not sent again', r.status === 200 && !asked.length && r.body.email_confirmation_required === false && saved()[0]?.name === 'Shilan Omar', JSON.stringify([r, asked]))
  reset({}, { email:'old@example.com' }); answer = [422, { code:422, error_code:'email_exists', msg:'A user with this email address has already been registered' }]
  r = await mine({ email:'taken@example.com', full_name:'Shilan Omar' })
  ok('my details: an address that Auth refuses is said at its field and nothing is saved', r.status === 400 && r.body.code === 'profile_email' && !saved().length && !/registered/.test(r.body.error), JSON.stringify(r))

  reset()
  r = await call(cs, 'cust1', 'customer-self')
  ok('the customer page never receives the internal login address', r.status === 200 && r.body.profile.email === null && !JSON.stringify(r.body).includes('customers.globall-cloud.internal'), JSON.stringify(r.body?.profile ?? r))
  reset({ name:null })
  r = await call(cs, 'cust1', 'customer-self')
  ok('also not as a name', r.status === 200 && !JSON.stringify(r.body).includes('customers.globall-cloud.internal'), JSON.stringify(r.body?.profile ?? r))

  reset()
  r = await post(pw, 'account-self-password', { password:' two words 4821 ' })
  ok('own password: Auth gets it exactly as typed, with the customer\'s own token', r.status === 200 && r.body.ok === true && asked.length === 1 && asked[0].method === 'PUT'
    && /\/auth\/v1\/user$/.test(asked[0].url) && asked[0].key === 'anon-key' && asked[0].token === 'Bearer cust1' && JSON.stringify(asked[0].body) === '{"password":" two words 4821 "}', JSON.stringify([r, asked]))
  for (const [what, reply, status, reason] of [
    ['well known',[422,{ code:422, error_code:'weak_password', msg:'Password is known to be weak and easy to guess, please choose a different one.', weak_password:{ reasons:['pwned'] } }],400,'known'],
    ['without digits',[422,{ code:'weak_password', message:'Password should contain at least one character of each: abc, 0123456789.' }],400,undefined],
    ['refused for another reason',[500,{ msg:'Database error' }],502,undefined]]) {
    reset(); answer = reply
    r = await post(pw, 'account-self-password', { password:'welcome123456' })
    ok('own password: ' + what + ' is not called changed', r.status === status && r.body.ok === undefined && r.body.reason === reason && !/Database|abc/.test(r.body.error), JSON.stringify(r))
  }
  for (const [what, password, refused] of [['7 characters','hawler7',/at least 8 characters/],['the own GC code',' GC-700 ',/GC code/]]) {
    reset()
    r = await post(pw, 'account-self-password', { password })
    ok('own password: ' + what + ' is refused before Auth is asked', r.status === 400 && refused.test(r.body.error) && !asked.length, JSON.stringify(r))
  }
  reset()
  r = await post(pw, 'account-self-password', { password:'hawler27' })
  ok('own password: 8 characters are enough for a customer', r.status === 200 && asked.length === 1 && asked[0].body.password === 'hawler27', JSON.stringify([r, asked]))
  // The same address answers a staff login too. There the 12 characters stay.
  const asStaff = (password) => call(pw, 'super_admin', 'account-self-password', { method:'POST', headers:{ 'content-type':'application/json' }, body:JSON.stringify({ password }) })
  reset({}, { email:'owner@example.test' })
  r = await asStaff('hawler27abc')
  ok('own password: a staff login still needs 12', r.status === 400 && /at least 12 characters/.test(r.body.error) && !asked.length, JSON.stringify(r))
  r = await asStaff('hawler27abcd')
  ok('own password: and takes 12', r.status === 200 && asked.length === 1, JSON.stringify([r, asked]))

  globalThis.fetch = realFetch; console.error = realError; delete fixtures.__me
  fixtures.customer_directory = savedDir; fixtures.__writes = []; fixtures.__authAdmin = []; fixtures.__rpc = []
}

// ---- super-admin-control: delete a customer, clear numbers, correct invoices (Super Admin only)
{
  const sa = await load('super-admin-control')
  const saPost = (role, action, data) => call(sa, role, 'super-admin-control', { method:'POST', headers:{ 'content-type':'application/json' }, body: JSON.stringify({ action, data }) })
  const writes = (table, op) => (fixtures.__writes ?? []).filter(w => w.table === table && (!op || w.op === op))
  const audits = (action) => writes('staff_activity_log', 'insert').filter(w => w.v.action === 'super_admin.' + action)
  const fresh = () => { fixtures.__writes = []; fixtures.__authAdmin = []; delete fixtures.__authAdminError }
  const C1 = '11111111-1111-4111-8111-111111111111', C2 = '22222222-2222-4222-8222-222222222222', C3 = '33333333-3333-4333-8333-333333333333', C4 = '44444444-4444-4444-8444-444444444444'
  const V1 = '55555555-5555-4555-8555-555555555555', V2 = '66666666-6666-4666-8666-666666666666', V3 = '77777777-7777-4777-8777-777777777777'
  const S1 = '88888888-8888-4888-8888-888888888888', S2 = '99999999-9999-4999-8999-999999999999'
  fixtures.customer_directory = [
    { id:C1, code:'GC-101', gc_code:'GC-101', name:'Clean customer', auth_user_id:'login-1', is_active:true, phone:'0750', phone2:'0770' },
    { id:C2, code:'GC-102', gc_code:'GC-102', name:'Customer with goods', auth_user_id:null, is_active:true },
    { id:C3, code:'GC-103', gc_code:'GC-103', name:'Linked to a staff login', auth_user_id:'accountant', is_active:false },
    { id:C4, code:'GC-104', gc_code:'GC-104', name:'Paid by code', auth_user_id:null, is_active:true },
  ]
  fixtures.cargo_load_items = [{ id:'li-1', directory_customer_id:C2 }]
  fixtures.finance_transactions = [{ id:1 }, { id:2, gc_code:'GC-104' }]
  fixtures.shipment_customer_links = []; fixtures.shipment_cargo_items = []; fixtures.warehouse_receipts = []; fixtures.warehouse_receipt_cartons = []; fixtures.shop_orders = []
  fixtures.__authUsers = { 'login-1': { id:'login-1', phone:'9647500000000', user_metadata:{ full_name:'Clean customer', phone:'0750', phone2:'0770', account_kind:'customer' } } }

  // only the Super Admin
  for (const role of ['admin','accountant','finance','operations','warehouse','driver']) {
    const res = await call(sa, role, `super-admin-control?view=customer_impact&id=${C1}`)
    ok(`super-admin-control refuses ${role}`, res.status === 403 && res.body.code === 'super_admin_only', JSON.stringify(res))
  }
  fresh(); r = await saPost('admin', 'purge_customer', { id:C1, confirm_gc_code:'GC-101' })
  ok('admin cannot delete a customer', r.status === 403 && !writes('customer_directory', 'delete').length)
  globalThis.__token = ''; { const res = await sa(new Request('https://x.test/super-admin-control', { headers:{} })); ok('super-admin-control without a login -> 401', res.status === 401) }
  r = await call(sa, 'nobody', `super-admin-control?view=customer_impact&id=${C1}`); ok('super-admin-control: a non-staff login -> 403', r.status === 403)
  { const res = await sa(new Request('https://x.test/super-admin-control', { method:'OPTIONS', headers:{ origin:'https://evil.test' } })); ok('super-admin-control CORS does not echo foreign origins', res.headers.get('access-control-allow-origin') === 'https://globall-cloud.pages.dev') }
  r = await saPost('super_admin', 'drop_everything', {}); ok('super-admin-control: unknown action -> 400', r.status === 400 && r.body.code === 'unknown_action')
  r = await call(sa, 'super_admin', 'super-admin-control?view=customer_impact&id=not-a-uuid'); ok('customer impact needs a real id', r.status === 400)

  // what is linked to a customer
  r = await call(sa, 'super_admin', `super-admin-control?view=customer_impact&id=${C1}`)
  ok('a customer without history can be deleted', r.status === 200 && r.body.deletable === true && r.body.customer.gc_code === 'GC-101', JSON.stringify(r.body))
  r = await call(sa, 'super_admin', `super-admin-control?view=customer_impact&id=${C2}`)
  ok('a customer with load lines cannot be deleted', r.status === 200 && r.body.deletable === false && r.body.history.load_lines === 1, JSON.stringify(r.body))
  r = await call(sa, 'super_admin', `super-admin-control?view=customer_impact&id=${C4}`)
  ok('finance entries under the GC code count as history', r.body.deletable === false && r.body.history.finance_entries === 1, JSON.stringify(r.body))
  r = await call(sa, 'super_admin', `super-admin-control?view=customer_impact&id=${C3.replace('3333','0000')}`); ok('impact of an unknown customer -> 404', r.status === 404)

  // permanent delete
  fresh(); r = await saPost('super_admin', 'purge_customer', { id:C1, confirm_gc_code:'GC-999' })
  ok('delete needs the exact GC code typed', r.status === 400 && r.body.code === 'confirm_mismatch' && !writes('customer_directory', 'delete').length && !fixtures.__authAdmin.length)
  fresh(); r = await saPost('super_admin', 'purge_customer', { id:C2, confirm_gc_code:'GC-102' })
  ok('a customer with history is refused and nothing is deleted', r.status === 409 && r.body.code === 'customer_has_history' && r.body.impact?.history?.load_lines === 1 && !writes('customer_directory', 'delete').length, JSON.stringify(r.body))
  fresh(); r = await saPost('super_admin', 'purge_customer', { id:C1, confirm_gc_code:'gc 101', reason:'duplicate entry' })
  ok('delete accepts the GC code typed loosely and removes the customer', r.status === 200 && r.body.deleted?.gc_code === 'GC-101' && writes('customer_directory', 'delete').length === 1, JSON.stringify(r.body))
  ok('delete also removes the customer login', r.body.login_deleted === true && fixtures.__authAdmin.some(a => a.op === 'delete' && a.id === 'login-1'))
  ok('delete is written to the activity log with the reason', audits('purge_customer').length === 1 && JSON.parse(audits('purge_customer')[0].v.details).reason === 'duplicate entry' && audits('purge_customer')[0].v.staff_id === 'super_admin')
  fresh(); r = await saPost('super_admin', 'purge_customer', { id:C3, confirm_gc_code:'GC-103' })
  ok('a login that belongs to a staff member is never deleted', r.status === 200 && r.body.login_deleted === false && !fixtures.__authAdmin.some(a => a.op === 'delete'), JSON.stringify(r.body))
  fresh(); fixtures.__authAdminError = 'auth down'; r = await saPost('super_admin', 'purge_customer', { id:C1, confirm_gc_code:'GC-101' })
  ok('a failed login removal is reported, not hidden', r.status === 200 && r.body.login_deleted === false && typeof r.body.warning === 'string' && !JSON.stringify(r.body).includes('auth down'), JSON.stringify(r.body))

  // clear phone numbers
  fresh(); r = await saPost('super_admin', 'clear_contacts', { id:C1, fields:['phone','password'] })
  ok('only contact fields can be cleared', r.status === 400 && r.body.code === 'invalid_fields' && !writes('customer_directory', 'update').length)
  fresh(); r = await saPost('admin', 'clear_contacts', { id:C1, fields:['phone'] })
  ok('admin cannot clear numbers here', r.status === 403)
  fresh(); r = await saPost('super_admin', 'clear_contacts', { id:C1, fields:['phone','phone2','phone'] })
  { const u = writes('customer_directory', 'update')[0]?.v
    ok('clearing numbers sets them to null', r.status === 200 && u && u.phone === null && u.phone2 === null && Object.keys(u).length === 2, JSON.stringify({ r, u })) }
  { const put = fixtures.__authAdmin.find(a => a.op === 'update')
    ok('the copy on the customer login is cleared too, other details kept', put && put.attrs.user_metadata.phone === '' && put.attrs.user_metadata.phone2 === '' && put.attrs.user_metadata.full_name === 'Clean customer' && put.attrs.user_metadata.account_kind === 'customer', JSON.stringify(put)) }
  ok('a phone kept on the login itself is reported', r.body.login_phone_kept === true)
  ok('clearing numbers is logged', audits('clear_contacts').length === 1 && JSON.parse(audits('clear_contacts')[0].v.details).fields.join() === 'phone,phone2')
  fresh(); r = await saPost('super_admin', 'clear_contacts', { id:C2, fields:['whatsapp_phone'] })
  ok('a customer without a login is cleared without touching Auth', r.status === 200 && !fixtures.__authAdmin.length)
  fresh(); fixtures.__authAdminError = 'auth down'; r = await saPost('super_admin', 'clear_contacts', { id:C1, fields:['phone'] })
  ok('a failed login update still clears the customer and warns', r.status === 200 && typeof r.body.warning === 'string' && writes('customer_directory', 'update').length === 1)

  // invoices
  fixtures.shipments = [...fixtures.shipments.filter(s => typeof s.id === 'number'), { id:S1, customer_user_id:'login-9' }, { id:S2, customer_user_id:'login-7' }]
  fixtures.shipment_invoices = [
    { id:V1, invoice_number:'INVOICE-2026-001', shipment_id:S1, total:100, paid_total:0, status:'issued', currency:'USD', line_items:[{ description:'SHEIN', amount:100 }] },
    { id:V2, invoice_number:'INVOICE-2026-002', shipment_id:S1, total:50, paid_total:20, status:'partially_paid', currency:'USD' },
    { id:V3, invoice_number:'INVOICE-2026-003', shipment_id:S2, total:30, paid_total:0, status:'void', currency:'USD' },
  ]
  fixtures.payment_transactions = [{ id:'p1', invoice_id:V2, status:'succeeded', transaction_type:'payment', amount:20 }]
  fixtures.payment_sessions = []
  fresh(); r = await saPost('super_admin', 'invoice_correct', { id:V1, invoice_number:'INVOICE-2026-010' })
  ok('an invoice correction needs a reason', r.status === 400 && r.body.code === 'reason_required' && !writes('shipment_invoices').length)
  fresh(); r = await saPost('super_admin', 'invoice_correct', { id:V1, invoice_number:'invoice-2026-002', reason:'typo' })
  ok('an invoice cannot take a number already in use', r.status === 409 && r.body.code === 'duplicate_number' && !writes('shipment_invoices', 'update').length, JSON.stringify(r))
  fresh(); r = await saPost('super_admin', 'invoice_correct', { id:V1, invoice_number:' invoice-2026-010 ', reason:'typo in number' })
  ok('the invoice number is corrected', r.status === 200 && writes('shipment_invoices', 'update')[0]?.v.invoice_number === 'INVOICE-2026-010' && writes('shipment_invoices', 'update')[0]?.v.updated_by === 'super_admin', JSON.stringify(r))
  ok('the correction is logged with the old number', JSON.parse(audits('invoice_correct')[0].v.details).before.invoice_number === 'INVOICE-2026-001')
  fresh(); r = await saPost('super_admin', 'invoice_correct', { id:V2, shipment_id:S2, reason:'wrong shipment' })
  ok('a paid invoice cannot move to another shipment', r.status === 409 && r.body.code === 'invoice_has_payments' && !writes('shipment_invoices', 'update').length)
  fresh(); r = await saPost('super_admin', 'invoice_correct', { id:V1, shipment_id:'aaaaaaaa-0000-4000-8000-000000000000', reason:'wrong shipment' })
  ok('moving to an unknown shipment -> 404', r.status === 404 && r.body.code === 'shipment_not_found')
  fresh(); r = await saPost('super_admin', 'invoice_correct', { id:V1, shipment_id:S2, reason:'wrong shipment' })
  { const u = writes('shipment_invoices', 'update')[0]?.v
    ok('an unpaid invoice moves to the right shipment and its customer', r.status === 200 && u?.shipment_id === S2 && u?.customer_user_id === 'login-7', JSON.stringify(u)) }
  fresh(); r = await saPost('super_admin', 'invoice_correct', { id:V1, invoice_number:'INVOICE-2026-001', reason:'nothing' })
  ok('a correction that changes nothing is refused', r.status === 400 && r.body.code === 'no_change')
  fresh(); r = await saPost('admin', 'invoice_void', { id:V1, reason:'wrong' }); ok('admin cannot cancel an invoice here', r.status === 403)
  fresh(); r = await saPost('super_admin', 'invoice_void', { id:V2, reason:'wrong' })
  ok('an invoice with money paid cannot be cancelled', r.status === 409 && r.body.code === 'invoice_has_payments' && !writes('shipment_invoices').length)
  fresh(); r = await saPost('super_admin', 'invoice_void', { id:V1, reason:'issued twice' })
  ok('an unpaid invoice is cancelled', r.status === 200 && writes('shipment_invoices', 'update')[0]?.v.status === 'void' && audits('invoice_void').length === 1)
  fresh(); r = await saPost('super_admin', 'invoice_restore', { id:V1, reason:'cancelled by mistake' })
  ok('only a cancelled invoice can be brought back', r.status === 409 && r.body.code === 'not_void')
  fresh(); r = await saPost('super_admin', 'invoice_restore', { id:V3, reason:'cancelled by mistake' })
  ok('a cancelled invoice is brought back as issued', r.status === 200 && writes('shipment_invoices', 'update')[0]?.v.status === 'issued')
  fresh(); r = await saPost('super_admin', 'invoice_delete', { id:V1, confirm_number:'INVOICE-2026-999', reason:'test invoice' })
  ok('deleting an invoice needs its number typed', r.status === 400 && r.body.code === 'confirm_mismatch' && !writes('shipment_invoices', 'delete').length)
  fresh(); fixtures.payment_transactions.push({ id:'p2', invoice_id:V3, status:'failed', transaction_type:'payment', amount:30 })
  r = await saPost('super_admin', 'invoice_delete', { id:V3, confirm_number:'INVOICE-2026-003', reason:'test invoice' })
  ok('an invoice with any payment record is kept', r.status === 409 && r.body.code === 'invoice_has_payment_records' && !writes('shipment_invoices', 'delete').length)
  fresh(); r = await saPost('super_admin', 'invoice_delete', { id:V1, confirm_number:'invoice-2026-001', reason:'test invoice' })
  ok('an invoice never paid is deleted', r.status === 200 && writes('shipment_invoices', 'delete').length === 1, JSON.stringify(r))
  ok('the deleted invoice is kept whole in the activity log', JSON.parse(audits('invoice_delete')[0].v.details).snapshot.line_items[0].description === 'SHEIN')

  // database errors stay generic
  fixtures.__dbError = 'customer_directory'; r = await call(sa, 'super_admin', `super-admin-control?view=customer_impact&id=${C1}`)
  ok('super-admin-control masks database errors', r.status === 500 && r.body.error === 'Internal server error' && !JSON.stringify(r.body).includes('secret_table'), JSON.stringify(r)); delete fixtures.__dbError
  delete fixtures.__authUsers; fresh()
}

// ---- customer-requests: match the existing customer, accept / reject / price / reopen
{
  const cr = await load('customer-requests')
  const Q = (n) => `00000000-0000-4000-8000-00000000000${n}`
  const savedDir = fixtures.customer_directory, savedQuotes = fixtures.quote_requests
  fixtures.customer_directory = [
    { id:'c-parez', code:'Gc-338', gc_code:null, name:'Parez', phone:'0781 612 4408', phone2:null, whatsapp_phone:null, email:null, auth_user_id:'u-parez', is_active:true, created_at:'2026-01-01' },
    { id:'c-other', code:'GC-9', gc_code:'GC-9', name:'Other', phone:null, phone2:null, whatsapp_phone:null, email:'other@x.test', auth_user_id:null, is_active:true, created_at:'2026-01-02' },
  ]
  fixtures.quote_requests = [
    { id:Q(1), customer_user_id:'u-parez', customer_name:'Parez', customer_phone:'07816124408', request_type:'shipment', status:'pending', quoted_by:null, updated_at:'t1' },
    { id:Q(2), customer_user_id:null, customer_name:'Parez', customer_phone:'+964 781 612 4408', request_type:'quote', status:'pending', quoted_by:null, updated_at:'t2' },
    { id:Q(3), customer_user_id:null, customer_name:'Other', customer_phone:null, customer_email:'Other@X.test', request_type:'quote', status:'pending', quoted_by:null, updated_at:'t3' },
    { id:Q(4), customer_user_id:'u-new', customer_name:'New', customer_phone:'0750 000 0000', request_type:'shipment', status:'accepted', quoted_by:'operations', decision_note:'ok', updated_at:'t4' },
  ]
  const post = (role, action, data) => call(cr, role, 'customer-requests', { method:'POST', headers:{ 'content-type':'application/json' }, body:JSON.stringify({ action, data }) })
  const writes = (table, op) => (fixtures.__writes ?? []).filter(w => w.table === table && (!op || w.op === op))
  let r = await call(cr, 'operations', 'customer-requests')
  const byId = Object.fromEntries((r.body?.items ?? []).map(x => [x.id, x]))
  ok('requests list loads for operations', r.status === 200 && Object.keys(byId).length === 4, JSON.stringify(r))
  ok('a request from a signed-in customer shows their existing GC code', byId[Q(1)]?.customer?.code === 'Gc-338' && byId[Q(1)].customer.id === 'c-parez' && byId[Q(1)].customer.match === 'account' && byId[Q(1)].customer.has_login === true, JSON.stringify(byId[Q(1)]))
  ok('a request matches by phone whatever the format', byId[Q(2)]?.customer?.id === 'c-parez' && byId[Q(2)].customer.match === 'phone', JSON.stringify(byId[Q(2)]))
  ok('a request matches by email, ignoring case', byId[Q(3)]?.customer?.id === 'c-other' && byId[Q(3)].customer.match === 'email' && byId[Q(3)].customer.has_login === false, JSON.stringify(byId[Q(3)]))
  ok('a request from a new person has no customer', byId[Q(4)]?.customer === null, JSON.stringify(byId[Q(4)]))
  ok('a decided request names who decided it', byId[Q(4)]?.decided_by_name === 'operations', JSON.stringify(byId[Q(4)]))
  for (const role of ['warehouse', 'delivery', 'finance']) { r = await call(cr, role, 'customer-requests'); ok(`${role} can read requests`, r.status === 200, JSON.stringify(r)) }
  r = await call(cr, 'driver', 'customer-requests'); ok('drivers cannot read requests', r.status === 403, JSON.stringify(r))
  r = await call(cr, 'nobody', 'customer-requests'); ok('a non-staff login cannot read requests', r.status === 403, JSON.stringify(r))
  globalThis.__token = ''; { const res = await cr(new Request('https://x.test/customer-requests', { headers:{} })); ok('customer-requests needs sign-in', res.status === 401) }
  { const res = await cr(new Request('https://x.test/customer-requests', { method:'OPTIONS', headers:{ origin:'https://evil.test' } })); ok('customer-requests CORS does not echo foreign origins', res.headers.get('access-control-allow-origin') === 'https://globall-cloud.pages.dev') }

  fixtures.__writes = []
  r = await post('operations', 'accept', { id:Q(1), decision_note:'  ' })
  const accUpdate = writes('quote_requests', 'update')[0]?.v
  ok('accept marks the request accepted', r.status === 200 && r.body?.quote?.status === 'accepted' && accUpdate?.status === 'accepted' && accUpdate.quoted_by === 'operations' && accUpdate.accepted_at && accUpdate.decision_note === null, JSON.stringify({ r, accUpdate }))
  const accNote = writes('customer_notifications', 'insert')[0]?.v
  ok('accept tells the customer in Kurdish and links to their requests', accNote?.customer_user_id === 'u-parez' && accNote.kind === 'request_accepted' && accNote.action_url === '/#requests' && /قبوڵکرا/.test(accNote.title) && accNote.event_key.startsWith(`quote:${Q(1)}:request_accepted:`), JSON.stringify(accNote))
  ok('accept is written to the audit log', writes('staff_activity_log', 'insert').some(w => w.v.action === 'accept_quote_request' && w.v.target_id === Q(1) && w.v.staff_id === 'operations'))

  fixtures.__writes = []
  r = await post('operations', 'reject', { id:Q(2), decision_note:'x' })
  ok('reject needs a reason', r.status === 400 && /reason/i.test(r.body?.error) && r.body.code === 'reason_required' && !writes('quote_requests', 'update').length, JSON.stringify(r))
  r = await post('operations', 'reject', { id:Q(1), decision_note:'Battery goods cannot fly' })
  const rejUpdate = writes('quote_requests', 'update')[0]?.v
  const rejNote = writes('customer_notifications', 'insert')[0]?.v
  ok('reject stores the reason', r.status === 200 && rejUpdate?.status === 'rejected' && rejUpdate.decision_note === 'Battery goods cannot fly', JSON.stringify({ r, rejUpdate }))
  ok('the customer sees the rejection reason', rejNote?.kind === 'quote_rejected' && rejNote.body.includes('Battery goods cannot fly'), JSON.stringify(rejNote))
  fixtures.__writes = []
  r = await post('operations', 'reject', { id:Q(3), decision_note:'Route closed' })
  ok('no in-app notice when the request has no customer login', r.status === 200 && !writes('customer_notifications').length, JSON.stringify(r))

  fixtures.__writes = []
  r = await post('warehouse', 'accept', { id:Q(1) }); ok('warehouse staff can read but not decide requests', r.status === 403 && !writes('quote_requests', 'update').length, JSON.stringify(r))
  r = await post('operations', 'accept', { id:Q(4) }); ok('a decided request cannot be decided again', r.status === 409 && r.body.code === 'not_open', JSON.stringify(r))
  r = await post('operations', 'accept', { id:Q(9) }); ok('an unknown request is 404', r.status === 404, JSON.stringify(r))
  r = await post('operations', 'accept', { id:'q1' }); ok('a request id must be a uuid', r.status === 400 && r.body.code === 'invalid_id', JSON.stringify(r))
  r = await post('operations', 'delete', { id:Q(1) }); ok('unknown actions are refused', r.status === 400 && r.body.code === 'unknown_action', JSON.stringify(r))
  r = await post('operations', 'approve', { id:Q(2) }); ok('a price needs a positive amount', r.status === 400 && r.body.code === 'invalid_amount', JSON.stringify(r))
  r = await post('operations', 'approve', { id:Q(2), quoted_amount:5, currency:'EUR' }); ok('a price needs a supported currency', r.status === 400 && r.body.code === 'invalid_currency', JSON.stringify(r))
  r = await post('operations', 'approve', { id:Q(2), quoted_amount:5, valid_until:'2020-01-01' }); ok('a price cannot already be expired', r.status === 400 && r.body.code === 'invalid_valid_until', JSON.stringify(r))
  r = await post('operations', 'approve', { id:Q(2), quoted_amount:120.456, currency:'usd' })
  ok('a price can be sent for a quote request', r.status === 200 && r.body?.quote?.status === 'quoted' && r.body.quote.quoted_amount === 120.46 && r.body.quote.currency === 'USD' && Date.parse(r.body.quote.valid_until) > Date.now() + 6 * 86400000, JSON.stringify(r))
  r = await post('operations', 'accept', { id:Q(1), decision_note:'x'.repeat(501) }); ok('notes are limited to 500 characters', r.status === 400 && r.body.code === 'note_too_long', JSON.stringify(r))

  fixtures.__writes = []
  r = await post('operations', 'reopen', { id:Q(4) }); ok('only an admin can reopen a decision', r.status === 403 && r.body.code === 'admin_only', JSON.stringify(r))
  r = await post('admin', 'reopen', { id:Q(1) }); ok('an open request cannot be reopened', r.status === 409 && r.body.code === 'already_open', JSON.stringify(r))
  r = await post('super_admin', 'reopen', { id:Q(4), decision_note:'Wrong button' })
  const reopenUpdate = writes('quote_requests', 'update')[0]?.v
  ok('Super Admin can reopen an accepted request', r.status === 200 && reopenUpdate?.status === 'pending' && reopenUpdate.decision_note === null && reopenUpdate.accepted_at === null, JSON.stringify({ r, reopenUpdate }))
  ok('reopen keeps the old decision in the audit log', writes('staff_activity_log', 'insert').some(w => w.v.action === 'reopen_quote_request' && JSON.parse(w.v.details).previous_status === 'accepted' && JSON.parse(w.v.details).previous_note === 'ok'))
  fixtures.__dbError = 'quote_requests'; r = await call(cr, 'operations', 'customer-requests')
  ok('customer-requests masks database errors', r.status === 500 && r.body.error === 'Internal server error' && !JSON.stringify(r.body).includes('secret_table'), JSON.stringify(r)); delete fixtures.__dbError
  fixtures.customer_directory = savedDir; fixtures.quote_requests = savedQuotes; fixtures.__writes = []
}

// ---- account-admin: creating staff never reassigns an existing login.
{
  const aa = await load('account-admin')
  const saved = { ...fixtures }
  const email = 'member_1@example.test'
  const data = { full_name: 'Staff fixture', email, role: 'operations', branch: 'dubai', send_invite: true }
  const add = (fields = {}, actor = 'super_admin') => call(aa,actor,'account-admin/', {
    method:'POST', headers:{'content-type':'application/json',origin:'https://globallcloud.com'},
    body:JSON.stringify({kind:'staff',action:'create',data:{...data,...fields}})
  })
  try {
    Object.assign(fixtures, {staff:[staff('super_admin'),staff('admin'),staff('operations'),staff('accountant')],customer_directory:[], __writes:[],__authAdmin:[],__authUsers:{},__authCreated:0})
    for (const send_invite of [true,false]) {
      fixtures.__authAdminError = { code: send_invite?'email_exists':'user_already_exists', status:422, message:'A user with this email address has already been registered. Private detail' }
      const r = await add({send_invite,password:'fake-test-pass-1'})
      ok('existing login is a safe staff conflict on '+(send_invite?'invite':'password'), r.status===409 && r.body.code==='staff_email_taken' && !JSON.stringify(r.body).includes('Private detail'),JSON.stringify(r))
    }
    ok('no mutations or automatic linking on an Auth conflict', !fixtures.__writes.length && fixtures.__authAdmin.map(a=>a.op).join()==='invite,create')
    const res=await aa(new Request('https://x.test/functions/v1/account-admin/',{
      method:'POST',headers:{authorization:'Bearer super_admin',origin:'https://globallcloud.com','content-type':'application/json'},
      body:JSON.stringify({kind:'staff',action:'create',data})
    }))
    ok('the primary staff site can read the conflict response',res.status===409 && res.headers.get('access-control-allow-origin')==='https://globallcloud.com')
    delete fixtures.__authAdminError
    fixtures.__authAdmin = []
    fixtures.staff.push({...staff('driver'),email:email.toUpperCase(),is_active:false})
    let r=await add()
    ok('inactive staff email is found case-insensitively before invitation',r.status===409 && r.body.code==='staff_exists')
    fixtures.staff.pop()
    fixtures.customer_directory=[{email:email.toUpperCase(),auth_user_id:null}]
    r=await add()
    ok('a customer contact cannot be auto-linked to a new staff login',r.status===409 && r.body.code==='staff_customer_email')
    fixtures.customer_directory=[]
    for (const actor of ['operations','accountant']) {
      r=await add({},actor)
      ok(actor+' cannot create staff',r.status===403)
    }
    r=await add({role:'super_admin'},'admin')
    ok('an admin cannot create a super admin',r.status===400 && r.body.code==='staff_fields')
    for (const [fields,code,status] of [
      [{id:'old-login'},'staff_fields',400], [{auth_user_id:'old-login'},'staff_fields',400], [{role:'super_admin'},'staff_fields',400],
      [{branch:'other'},'staff_fields',400], [{email:'not-an-email'},'staff_email_invalid',400],
      [{send_invite:false,password:'short'},'staff_password',422],
      [{send_invite:false,password:'hawler27abc'},'staff_password',422],
    ]) {
      r=await add(fields)
      ok('reject invalid staff data before creating a login '+Object.keys(fields)[0],r.status===status && r.body.code===code)
    }
    ok('rejected staff forms perform no auth operation or write',!fixtures.__writes.length && !fixtures.__authAdmin.length)
    for(const [code,status,want] of [['weak_password',422,'staff_password'],['email_address_invalid',400,'staff_email_invalid'],['over_email_send_rate_limit',429,'staff_rate_limit']]){
      fixtures.__authAdminError={code,status,message:'Private provider detail'}
      r=await add({send_invite:code!=='weak_password',password:'sample_password'})
      ok('safe response for '+code,r.status>=400 && r.status<500 && r.body.code===want && !JSON.stringify(r.body).includes('Private provider detail'))
    }
    for(const [send_invite,message,want] of [
      [true,'Error sending invite email','staff_invite_blocked'],
      [true,'Error sending invitation email','staff_invite_blocked'],
      [true,'Unexpected failure','staff_unconfirmed'],
      [false,'Error sending invite email','staff_unconfirmed']
    ]) {
      const before=fixtures.__authAdmin.length
      fixtures.__authAdminError={status:500,code:'unexpected_failure',message:message+' [private SMTP detail]'}
      r=await add({send_invite,password:'fixture-password-1'})
      ok('mail failure classification '+want,r.status===(want==='staff_invite_blocked'?422:503) &&
        r.body.code===want && !JSON.stringify(r.body).includes('private SMTP detail'))
      ok('no retry, implicit password change or profile write on mail failure',fixtures.__authAdmin.length===before+1 && !fixtures.__writes.length)
    }
    delete fixtures.__authAdminError
    fixtures.__authAdmin=[]
    for(const actor of ['admin','super_admin']) for(const send_invite of [true,false]){
      fixtures.__writes=[]
      const password='  Test-credential-123!  '
      r=await add({email:'  '+email.toUpperCase()+'  ',send_invite,password},actor)
      const step=fixtures.__authAdmin.at(-1)
      const written=fixtures.__writes.filter(w=>w.table==='staff')
      ok('staff insert leaves generated active to PostgreSQL',written[0]?.v.is_active===true && !Object.hasOwn(written[0].v,'active'))
      ok('staff account confirmed only after an insert '+send_invite, r.status===200 && r.body.status===(send_invite?'invited':'created') && r.body.auth_user_id===r.body.staff.id && r.body.staff.email===email && r.body.staff.role==='operations' && r.body.staff.branch==='dubai' && written.length===1 && written[0].op==='insert',JSON.stringify(r))
      ok('the password is passed intact only to the password method', step.op===(send_invite?'invite':'create') && step.attrs.email===email && (send_invite?!('password' in step.attrs):step.attrs.password===password))
      if (send_invite) ok('invited staff land on their own password settings', step.attrs.redirectTo==='https://globallcloud.com/staff?tab=settings')
      ok(actor+' created an active employee and one audit without password',r.body.staff.active && r.body.staff.is_active && fixtures.__writes.filter(w=>w.table==='staff_activity_log' && w.v.action==='create_staff_account' && w.v.staff_id===actor).length===1 && !JSON.stringify([r.body,fixtures.__writes]).includes(password))
    }
    fixtures.__insertErrors={staff:[{code:'42501',message:'Private db detail'}]}
    fixtures.__writes=[]
    r=await add()
    ok('a missing directory write after Auth success is not a confirmed save or a retry',r.status>=500 && r.body.code==='staff_incomplete' && !JSON.stringify(r.body).includes('Private db detail') && !fixtures.__writes.some(w=>w.table==='staff_activity_log') && !fixtures.__authAdmin.some(w=>['delete','update'].includes(w.op)))
  } finally {
    for(const k of Object.keys(fixtures)) if(!(k in saved)) delete fixtures[k]
    Object.assign(fixtures,saved)
  }
}

// ---- account-admin: a new customer is one new record with a login, whichever way the number and the code are typed.
{
  const aa = await load('account-admin')
  const saved = { ...fixtures }
  // Newest first, as the database answers. GC-1552 is older than GC-1170, so the staff's own counting goes on at GC-1171.
  const here = [
    { id:'c-1170', code:'GC-1170', gc_code:'GC-1170', name:'Shilan', phone:'+9647501112233', note:'Fragile', created_at:'2027-01-02T12:00:00Z', is_active:true },
    { id:'c-1552', code:'GC-1552', gc_code:'GC-1552', name:'Aras', phone:null, created_at:'2026-12-21T08:00:00Z', is_active:true },
  ]
  const wrote = op => fixtures.__writes.filter(w => w.table==='customer_directory' && w.op===op)
  const untouched = () => !fixtures.__writes.length && !fixtures.__authAdmin.length
  const ask = (action, data, { customers = here, errors, token = 'super_admin' } = {}) => {
    Object.assign(fixtures, { staff:[staff('super_admin'),staff('admin')], customer_directory: structuredClone(customers),
      __writes:[], __orders:[], __authAdmin:[], __authUsers:{}, __authCreated:0, __authAdminErrors: errors })
    return call(aa, token, 'account-admin/', { method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({ kind:'customer', action, data }) })
  }
  const create = (data, options) => ask('create', { name:'Hemin', send_invite:false, ...data }, options)
  try {
    for (const [typed, number] of [['0750 123 4567','+9647501234567'],['750-123-4567','+9647501234567'],['+964 0750 123 4567','+9647501234567'],['00964 750 123 4567','+9647501234567'],['050 720 6201','+971507206201'],['+44 7911 123456','+447911123456']]) {
      const r = await create({ phone: typed, gc_code: '1171' })
      const row = wrote('insert')[0]?.v, login = fixtures.__authAdmin.find(a => a.op==='create')?.attrs
      ok('a new customer gets a login with the number typed as '+typed, r.status===200 && r.body.status==='linked' && r.body.temporary_password?.length>=12 && !r.body.warning &&
        row?.phone===number && row.auth_user_id==='auth-1' && login?.phone===number && login.phone_confirm===true, JSON.stringify([r, row, login]))
    }
    for (const phone of ['12345','0750 123 45','7501234567890123','call me']) {
      const r = await create({ phone, gc_code: '1171' })
      ok('a number that is not complete is sent back before anything is saved: '+phone, r.status===400 && r.body.field==='phone' && /0750 123 4567/.test(r.body.error) && untouched(), JSON.stringify(r))
    }
    for (const typed of ['GC-1171','gc 1171','1171','gc1171','GC-01171']) {
      const r = await create({ gc_code: typed })
      ok('the code is understood as '+typed, r.status===200 && wrote('insert')[0]?.v.gc_code==='GC-1171' && wrote('insert')[0].v.code==='GC-1171', JSON.stringify([r, fixtures.__writes]))
    }
    for (const gc_code of ['GC-ABC','GC-12-3','Hemin','GC-']) {
      const r = await create({ gc_code })
      ok('a code without a number is sent back before anything is saved: '+gc_code, r.status===400 && r.body.field==='gc_code' && /GC-1088/.test(r.body.error) && untouched(), JSON.stringify(r))
    }
    for (const gc_code of ['', '  ', undefined, null]) {
      const r = await create({ gc_code })
      ok('without a code the customer gets the number after the newest one ('+JSON.stringify(gc_code)+')', r.status===200 && wrote('insert')[0]?.v.gc_code==='GC-1171' && r.body.customer.gc_code==='GC-1171' &&
        fixtures.__orders.some(o => o.table==='customer_directory' && o.col==='created_at'), JSON.stringify([r, fixtures.__writes]))
    }
    {
      const r = await create({}, { customers: [...here, { ...here[1], id:'c-1171', code:'GC-1171', gc_code:'GC-1171', created_at:'2026-11-01T08:00:00Z' }] })
      ok('a number that is already used is left out', r.status===200 && wrote('insert')[0]?.v.gc_code==='GC-1172', JSON.stringify(r))
    }
    {
      // Somebody else saves the same automatic number first.
      fixtures.__insertErrors = { customer_directory: [{ code:'23505', message:'duplicate key value violates unique constraint "customer_directory_code_key"', details:'Key (code)=(GC-1171) already exists.' }] }
      const r = await create({})
      ok('an automatic number that was just taken is replaced by a new one, with one login', r.status===200 && wrote('insert').map(w => w.v.gc_code).join()==='GC-1171,GC-1172' && fixtures.__authAdmin.filter(a => a.op==='create').length===1 && !fixtures.__authAdmin.some(a => a.op==='delete'), JSON.stringify([r, fixtures.__authAdmin]))
      fixtures.__insertErrors = { customer_directory: [{ code:'23505', message:'duplicate key value violates unique constraint "customer_directory_code_key"', details:'Key (code)=(GC-1171) already exists.' }] }
      const typed = await create({ gc_code:'GC-1171' })
      ok('a typed code is never changed', typed.status===409 && wrote('insert').length===1 && fixtures.__authAdmin.some(a => a.op==='delete' && a.id==='auth-1'), JSON.stringify([typed, fixtures.__authAdmin]))
      delete fixtures.__insertErrors
    }
    for (const gc_code of ['GC-1170','1170','gc 1170']) {
      const r = await create({ gc_code, phone:'0750 123 4567' })
      ok('a code that belongs to somebody never replaces that customer: '+gc_code, r.status===409 && r.body.code==='customer_exists' && r.body.customers?.length===1 &&
        r.body.customers[0].id==='c-1170' && r.body.customers[0].gc_code==='GC-1170' && r.body.customers[0].name==='Shilan' && Object.keys(r.body.customers[0]).length===3 && untouched(), JSON.stringify(r))
    }
    {
      const r = await create({ phone:'0750 111 2233' })
      ok('a number that belongs to somebody is a question, not a replacement', r.status===409 && r.body.code==='phone_in_use' && r.body.customers?.[0]?.gc_code==='GC-1170' && untouched(), JSON.stringify(r))
      const second = await create({ phone:'0750 111 2233', confirmed:true }, { errors:[{ code:'phone_exists', status:422, message:'Phone number already registered by another user' }] })
      const logins = fixtures.__authAdmin.filter(a => a.op==='create')
      ok('two customers can share a number, and both have a login', second.status===200 && second.body.status==='linked' && logins.length===2 && logins[0].attrs.phone==='+9647501112233' && !('phone' in logins[1].attrs) && !('phone_confirm' in logins[1].attrs) &&
        wrote('insert')[0]?.v.phone==='+9647501112233' && wrote('insert')[0].v.auth_user_id==='auth-1' && !wrote('update').length, JSON.stringify([second, logins, fixtures.__writes]))
    }
    {
      // A slow answer is often tried again. The customer of the first try is shown, not made twice.
      const made = minutes => [{ ...here[1], id:'c-1171', code:'GC-1171', gc_code:'GC-1171', name:'Hemin', created_at: new Date(Date.now() - minutes * 60e3).toISOString() }, ...here]
      const r = await create({}, { customers: made(2) })
      ok('a second try names the customer of the first one', r.status===409 && r.body.code==='just_created' && r.body.customers?.[0]?.gc_code==='GC-1171' && untouched(), JSON.stringify(r))
      const second = await create({ confirmed:true }, { customers: made(2) })
      ok('two customers can have the same name', second.status===200 && wrote('insert')[0]?.v.gc_code==='GC-1172', JSON.stringify(second))
      const later = await create({}, { customers: made(11) })
      ok('an older customer with the same name is no second try', later.status===200 && wrote('insert')[0]?.v.gc_code==='GC-1172', JSON.stringify(later))
      const other = await create({ name:'Rebin' }, { customers: made(2) })
      ok('another name is no second try', other.status===200 && wrote('insert')[0]?.v.gc_code==='GC-1172', JSON.stringify(other))
    }
    // A customer's password: 8 characters, with an English letter and a digit. A staff login keeps 12.
    for (const password of ['hawler7','abcdefgh','12345678']) {
      const r = await create({ password })
      ok('a password that the login refuses is sent back before anything is saved: '+password, r.status===400 && r.body.field==='password' && /at least 8 characters/.test(r.body.error) && untouched(), JSON.stringify(r))
    }
    for (const [field, value] of [['email','hemin@example'],['whatsapp_phone','0770 76'],['whatsapp_group_id','two words']]) {
      const r = await create({ [field]: value })
      ok('the page is told which field is wrong: '+field, r.status===400 && r.body.field===field && untouched(), JSON.stringify(r))
    }
    {
      // Sixteen characters without one digit are drawn one time in ten, and the login refuses them.
      const draw = Object.getOwnPropertyDescriptor(globalThis.crypto, 'getRandomValues')
      const real = globalThis.crypto.getRandomValues.bind(globalThis.crypto)
      let drawn = 0
      Object.defineProperty(globalThis.crypto, 'getRandomValues', { configurable:true, value: bytes => ++drawn===1 ? bytes.fill(0) : real(bytes) })
      const r = await create({})
      if (draw) Object.defineProperty(globalThis.crypto, 'getRandomValues', draw); else delete globalThis.crypto.getRandomValues
      ok('the automatic password always has letters and digits', r.status===200 && drawn>1 && /[A-Za-z]/.test(r.body.temporary_password) && /[0-9]/.test(r.body.temporary_password) && r.body.temporary_password.length===16, JSON.stringify([drawn, r.body.temporary_password]))
    }
    {
      for (const password of ['hawler27','Hawler2027abc']) {
        const r = await create({ password })
        ok('a good password is used as typed: '+password, r.status===200 && r.body.temporary_password===password, JSON.stringify(r))
      }
      const wa = await create({ phone:'0750 123 4567', phone2:'0751 222 3344', whatsapp_phone:'0770 765 4321' })
      ok('the other numbers may be typed the same way', wa.status===200 && wrote('insert')[0]?.v.whatsapp_phone==='+9647707654321' && wrote('insert')[0].v.phone2==='+9647512223344', JSON.stringify([wa, fixtures.__writes]))
      fixtures.__insertErrors = { customer_directory: [{ code:'P0001', details:null, hint:null, message:'Customer code must match GC-<number>' }] }
      const odd = await create({})
      ok('the database answers in words, and no login is left behind', odd.status===500 && odd.body.error==='Customer code must match GC-<number>' && fixtures.__authAdmin.some(a => a.op==='delete' && a.id==='auth-1'), JSON.stringify(odd))
      delete fixtures.__insertErrors
      // The browser shows an answer only to the site it is addressed to.
      for (const [site, data] of [['https://globallcloud.com', { phone:'12345' }], ['https://globall-cloud.pages.dev', { phone:'12345' }], ['https://globallcloud.com', { gc_code:'GC-1170' }]]) {
        globalThis.__token = 'super_admin'
        const res = await aa(new Request('https://x.test/functions/v1/account-admin/', { method:'POST', headers:{ authorization:'Bearer super_admin', origin:site, 'content-type':'application/json' },
          body: JSON.stringify({ kind:'customer', action:'create', data:{ name:'Hemin', send_invite:false, ...data } }) }))
        ok('a refusal can be read on '+site, res.status>=400 && res.status<500 && res.headers.get('access-control-allow-origin')===site && Boolean((await res.json()).error), site+' '+res.status+' '+res.headers.get('access-control-allow-origin'))
      }
      const other = await create({ phone:'0750 123 4567' }, { token:'admin' })
      ok('only the Super Admin makes customers', other.status===403 && untouched(), JSON.stringify(other))
    }
    {
      const linked = [{ ...here[0], auth_user_id:'u-1170' }]
      const r = await ask('update', { id:'c-1170', phone:'0770 765 4321' }, { customers: linked })
      ok('a changed number is understood the same way', r.status===200 && wrote('update')[0]?.v.phone==='+9647707654321' && fixtures.__authAdmin.find(a => a.op==='update')?.attrs.phone==='+9647707654321', JSON.stringify([r, fixtures.__writes, fixtures.__authAdmin]))
      const shared = await ask('update', { id:'c-1170', phone:'0770 765 4321', city:'Koya' }, { customers: linked, errors:[{ code:'phone_exists', status:422, message:'Phone number already registered by another user' }] })
      const changes = fixtures.__authAdmin.filter(a => a.op==='update')
      ok('a number that another login has does not stop the change', shared.status===200 && wrote('update')[0]?.v.city==='Koya' && changes.length===2 && !('phone' in changes[1].attrs), JSON.stringify([shared, changes]))
      const note = 'two numbers: 0750 / 0770'
      const old = await ask('update', { id:'c-1170', phone:note, city:'Koya' }, { customers: [{ ...linked[0], phone:note }] })
      ok('an older number that cannot be read does not stop other changes', old.status===200 && wrote('update')[0]?.v.city==='Koya' && wrote('update')[0].v.phone===note && !('phone' in (fixtures.__authAdmin.find(a => a.op==='update')?.attrs ?? {})), JSON.stringify([old, fixtures.__authAdmin]))
      const wrong = await ask('update', { id:'c-1170', phone:'0770 765 43', city:'Koya' }, { customers: linked })
      ok('a new number that is not complete is sent back before anything is saved', wrong.status===400 && /0750 123 4567/.test(wrong.body.error) && !wrote('update').length && !fixtures.__authAdmin.some(a => a.op==='update'), JSON.stringify([wrong, fixtures.__writes]))
      for (const [what, password] of [['changed','abcdefgh'],['changed','hawler7']]) {
        const weak = await ask('update', { id:'c-1170', password }, { customers: linked })
        ok('a password that the login refuses is not '+what+': '+password, weak.status===400 && weak.body.field==='password' && untouched(), JSON.stringify([weak, fixtures.__authAdmin]))
        const bound = await ask('bind', { id:'c-1170', identity_verified:true, confirmed_gc_code:'GC-1170', password })
        ok('nor given to an account: '+password, bound.status===400 && bound.body.field==='password' && !wrote('update').length && !fixtures.__authAdmin.some(a => a.op==='create'), JSON.stringify([bound, fixtures.__authAdmin]))
      }
      const short = await ask('update', { id:'c-1170', password:'hawler27' }, { customers: linked })
      ok('8 characters are enough for a change', short.status===200 && fixtures.__authAdmin.find(a => a.op==='update')?.attrs.password==='hawler27', JSON.stringify([short, fixtures.__authAdmin]))
      const given = await ask('bind', { id:'c-1170', identity_verified:true, confirmed_gc_code:'GC-1170', password:'hawler27' })
      ok('and for a new account', given.status===200 && fixtures.__authAdmin.find(a => a.op==='create')?.attrs.password==='hawler27', JSON.stringify([given, fixtures.__authAdmin]))
      // A password that is long enough but stands in the list of leaked ones.
      for (const [what, action, more, customers] of [['a change','update',{ id:'c-1170' },linked],['a new account','bind',{ id:'c-1170', identity_verified:true, confirmed_gc_code:'GC-1170' },undefined],
        ['a new customer','create',{ name:'Hemin', city:'Erbil' },undefined]]) {
        const known = { code:'weak_password', message:'Password is known to be weak and easy to guess, please choose a different one.', reasons:['pwned'] }
        const r = await ask(action, { ...more, password:'welcome123456' }, { ...(customers ? { customers } : {}), errors:[known] })
        ok(what+': a well known password is refused at its field', r.status===400 && r.body.field==='password' && /well known/.test(r.body.error) && !wrote('insert').length && !wrote('update').length, JSON.stringify(r))
      }
      const two = await ask('update', { id:'c-1170', phone2:'0751 222 3344' }, { customers: linked })
      ok('the second number is understood the same way', two.status===200 && wrote('update')[0]?.v.phone2==='+9647512223344', JSON.stringify([two, fixtures.__writes]))
    }
  } finally {
    for (const key of Object.keys(fixtures)) delete fixtures[key]
    Object.assign(fixtures, saved)
  }
}

// ---- account-admin: every target is checked against the current staff record.
{
  const aa = await load('account-admin')
  const saved = { ...fixtures }
  const when='2026-12-22T14:15:16.123456+00:00'
  const peer={...staff('admin'),id:'peer',email:'peer@example.test',updated_at:when}
  const post=(actor,action,data,kind='staff')=>call(aa,actor,'account-admin/',{
    method:'POST',headers:{'content-type':'application/json',origin:'https://globallcloud.com'},
    body:JSON.stringify({kind,action,data})
  })
  const edit=(actor,id,patch={})=>post(actor,'update',{id,expected_updated_at:when,...patch})
  try {
    Object.assign(fixtures,{staff:[...['super_admin','admin','operations','warehouse','accountant','driver'].map(role=>({...staff(role),updated_at:when})),
      {...staff('admin'),id:'inactive',is_active:false},{...staff('admin'),id:'legacy-off',active:false},peer],
      customer_directory:[],__authAdmin:[],__writes:[],__eqs:[],__authCreated:0,__authUsers:{}})
    for (const actor of ['admin','super_admin']) {
      for (const target of ['operations','peer']) {
        fixtures.__writes=[]
        fixtures.__eqs=[]
        const r=await edit(actor,target,{full_name:'Edited',role:'admin',branch:'dubai',is_active:false})
        const changes=fixtures.__writes.filter(w=>w.table==='staff')
        ok('staff edit leaves generated active to PostgreSQL',changes[0]?.v.is_active===false && !Object.hasOwn(changes[0].v,'active'))
        ok(actor+' can edit '+target+' and both active flags',r.status===200 && r.body.id===target && r.body.role==='admin' && r.body.branch==='dubai' && r.body.is_active===false && r.body.active===false && changes.length===1 && changes[0].op==='update',JSON.stringify(r))
        ok('the role and version read are conditions on the write',fixtures.__eqs.some(e=>e.col==='role' && e.val===(target==='peer'?'admin':'operations')) && fixtures.__eqs.some(e=>e.col==='updated_at' && e.val===when))
        ok('directory edit is audited once without editing login credentials',!fixtures.__authAdmin.length && fixtures.__writes.filter(w=>w.table==='staff_activity_log' && w.v.staff_id===actor && w.v.action==='update_staff_account').length===1)
      }
    }
    fixtures.__writes=[]
    for(const changes of [{full_name:'Other'},{role:'admin'},{branch:'dubai'},{is_active:false},{email:'other@example.test'},{password:'fixture-only-1234'}]) {
      const r=await edit('admin','super_admin',changes)
      ok('admin cannot change Super Admin '+Object.keys(changes)[0],r.status===403 && r.body.code==='staff_protected',JSON.stringify(r))
    }
    for(const op of ['archive','delete']) for(const id of ['super_admin','peer']) {
      ok('admin cannot '+op+' account '+id,(await post('admin',op,{id})).status===403)
    }
    fixtures.customer_directory=[{id:'legacy',auth_user_id:'super_admin'}]
    ok('legacy customer links cannot remove a staff login',(await post('admin','archive',{id:'legacy',hard_delete_auth:true},'customer')).status===403)
    fixtures.customer_directory=[]
    for(const patch of [{role:'super_admin'},{email:'new@example.test'},{password:'new-password-fixture'},{auth_user_id:'super_admin'}]) {
      ok('protected field on ordinary employee '+Object.keys(patch)[0],(await edit('admin','operations',patch)).status===403)
    }
    for(const actor of ['admin','super_admin']){
      ok('no self role change via staff settings '+actor,(await edit(actor,actor,{role:'operations'})).status===403)
      ok('no Super Admin promotion through directory '+actor,(await edit(actor,'peer',{role:'super_admin'})).status===403)
    }
    for(const actor of ['inactive','legacy-off','operations','warehouse','accountant','driver']){
      ok(actor+' cannot edit staff',(await edit(actor,'peer',{branch:'erbil'})).status===403)
      ok(actor+' cannot create staff',(await post(actor,'create',{full_name:'Test',email:'staff@example.test',role:'driver'})).status===403)
    }
    ok('staff management does not grant customer creation',(await post('admin','create',{name:'Other'},'customer')).status===403)
    ok('staff edits validate the chosen branch',(await edit('admin','peer',{branch:'unknown'})).status===400)
    const stale=await edit('admin','peer',{branch:'erbil',expected_updated_at:'older'})
    ok('an outdated form is rejected before any attempt to save',stale.status===409 && stale.body.code==='staff_changed')
    ok('protected operations never call Auth or write',!fixtures.__authAdmin.length && !fixtures.__writes.length)
    for (const change of [{role:'super_admin'},{updated_at:'newer'}]) {
      fixtures.staff[fixtures.staff.length-1]=peer
      let reads=0
      fixtures.__waitRead=async table=>{
        if(table==='staff' && ++reads===2) fixtures.staff[fixtures.staff.length-1]={...peer,...change}
      }
      const r=await edit('admin','peer',{full_name:'New'})
      delete fixtures.__waitRead
      ok('concurrent change to '+Object.keys(change)[0]+' stops the edit without a success audit', r.status===409 && r.body.code==='staff_changed' && !fixtures.__writes.some(w=>w.table==='staff_activity_log') && !fixtures.__authAdmin.length,JSON.stringify(r))
    }
  } finally {
    for(const k of Object.keys(fixtures)) if(!(k in saved)) delete fixtures[k]
    Object.assign(fixtures,saved)
  }
}

// ---- account-admin: duplicate GC codes and literal search text
{
  const aa = await load('account-admin')
  const savedDir = fixtures.customer_directory
  fixtures.customer_directory = []; fixtures.__writes = []; fixtures.__ilikes = []
  // Two "create customer" clicks race for one GC code: the second insert hits the unique key.
  fixtures.__insertErrors = { customer_directory:[{ code:'23505', message:'duplicate key value violates unique constraint "customer_directory_code_key"', details:'Key (code)=(GC-340) already exists.' }] }
  let r = await call(aa, 'super_admin', 'account-admin', { method:'POST', headers:{ 'content-type':'application/json' }, body: JSON.stringify({ kind:'customer', action:'create', data:{ name:'Test', gc_code:'GC-340' } }) })
  ok('account-admin answers a taken GC code with 409 and a clear message, not 500', r.status === 409 && /GC/.test(r.body?.error || '') && !/duplicate key/.test(r.body?.error || ''), JSON.stringify(r))
  fixtures.__insertErrors = { customer_directory:[{ code:'23505', message:'duplicate key value violates unique constraint "customer_directory_phone_key"' }] }
  r = await call(aa, 'super_admin', 'account-admin', { method:'POST', headers:{ 'content-type':'application/json' }, body: JSON.stringify({ kind:'customer', action:'create', data:{ name:'Test 2', gc_code:'GC-341' } }) })
  ok('account-admin answers any other taken unique key with 409', r.status === 409 && !/duplicate key/.test(r.body?.error || ''), JSON.stringify(r))
  fixtures.__insertErrors = { customer_directory:[{ code:'42501', message:'permission denied for table customer_directory' }] }
  r = await call(aa, 'super_admin', 'account-admin', { method:'POST', headers:{ 'content-type':'application/json' }, body: JSON.stringify({ kind:'customer', action:'create', data:{ name:'Test 3', gc_code:'GC-342' } }) })
  ok('account-admin keeps 500 for database errors that are not a taken key', r.status === 500, JSON.stringify(r))
  fixtures.__insertErrors = null
  // Customer search: %, _ and \ typed by staff are matched as text, not as LIKE wildcards.
  r = await call(aa, 'operations', 'account-admin?kind=customer_match&q=' + encodeURIComponent('GC_3%'))
  const pats = (fixtures.__ilikes || []).filter(x => x.table === 'customer_directory').map(x => x.val)
  ok('customer search escapes LIKE wildcards in what staff type', r.status === 200 && pats.length > 0 && pats.every(v => v === '%GC\\_3\\%%'), JSON.stringify({ status:r.status, pats }))
  fixtures.customer_directory = savedDir; fixtures.__writes = []; fixtures.__ilikes = []
}

// ---- account-admin: customer onboarding (phone import, activation links)
{
  const { createHash } = await import('node:crypto')
  const sha = (v) => createHash('sha256').update(v).digest('hex')
  const aa = await load('account-admin')
  const saved = { dir: fixtures.customer_directory, links: fixtures.customer_activation_links, users: fixtures.__authUsers }
  const post = (who, action, data) => call(aa, who, 'account-admin', { method:'POST', headers:{ 'content-type':'application/json' }, body: JSON.stringify({ kind:'customer', action, data }) })
  const U = (n) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
  const cust = (n, extra) => ({ id:U(n), code:'GC-' + n, gc_code:'GC-' + n, normalized_gc_code:'GC-' + n, name:'Customer ' + n, phone:null, whatsapp_phone:null, auth_user_id:null, is_active:true, created_at:'2026-01-0' + (n % 9 + 1), ...extra })
  const reset = () => {
    fixtures.customer_directory = [
      cust(501), cust(502, { phone:'0750 123 4567' }), cust(503, { phone:'+9647709998877', auth_user_id:'u503' }),
      cust(504, { phone:'+9647501110000', is_active:false }), cust(505, { phone:'+9647501110001', auth_user_id:'operations' }),
    ]
    fixtures.customer_activation_links = []; fixtures.__writes = []; fixtures.__authAdmin = []; fixtures.__authCreated = 0; fixtures.__authUsers = {}
  }
  reset()
  for (const who of ['admin', 'operations', 'accountant']) for (const action of ['invites', 'import_phones', 'invite']) {
    const r = await post(who, action, { rows:[{ gc_code:'GC-501', phone:'07501112233' }], ids:[U(501)] })
    ok(`onboarding ${action} is Super Admin only (${who} -> 403)`, r.status === 403, JSON.stringify(r))
  }
  ok('refused onboarding calls write nothing', !(fixtures.__writes || []).length)

  // Preview: every row gets a status; nothing is written.
  const rows = [
    { gc_code:'gc 501', phone:'0750 111 2233' },     // new (Excel style, spaces)
    { gc_code:'502', phone:'+964 750 123 4567' },     // same as 0750 123 4567 on file
    { gc_code:'GC-503', phone:'٠٧٧١ ٠٠٠ ٠٠٠٠' },       // different (Arabic-Indic digits)
    { gc_code:'GC-599', phone:'07501112233' },        // not found; same number as GC-501
    { gc_code:'hello', phone:'07501112244' },         // invalid GC
    { gc_code:'GC-502', phone:'12345' },              // invalid phone
    { gc_code:'GC-506', phone:'07501111111' }, { gc_code:'GC-506', phone:'07502222222' }, // conflict
    { gc_code:'GC-0501', phone:'7501112233' },        // duplicate of the first row (leading 0s, no 0 prefix)
  ]
  let r = await post('super_admin', 'import_phones', { rows, apply:false })
  const st = (r.body?.rows || []).map((x) => x.status)
  ok('phone import preview classifies every row', r.status === 200 && st.join() === 'new,same,different,not_found,invalid_gc,invalid_phone,conflict,conflict,duplicate', JSON.stringify(st))
  ok('phone import normalises to +964', r.body?.rows?.[0]?.phone === '+9647501112233' && r.body?.rows?.[2]?.phone === '+9647710000000', JSON.stringify(r.body?.rows?.slice(0, 3)))
  ok('phone import reports a number shared with another GC', r.body?.rows?.[3]?.shared_with?.includes('GC-501') && r.body?.rows?.[0]?.shared_with?.includes('GC-599'))
  ok('phone import preview writes nothing', !(fixtures.__writes || []).length && r.body?.applied === false)
  r = await post('super_admin', 'import_phones', { rows: Array.from({ length: 2001 }, () => ({ gc_code:'GC-1', phone:'07501112233' })) })
  ok('phone import refuses more than 2000 rows', r.status === 400, JSON.stringify(r).slice(0, 200))

  const messy = await post('super_admin','import_phones',{rows:[
    {gc_code:'GC-501',phone:'+12025/550161'},
    {gc_code:'GC-501',phone:'=07501112233'},
    {gc_code:'GC-501',phone:'07501112233' + ' '.repeat(70) + '07502223344'},
    {gc_code:'GC-501' + ' '.repeat(40) + 'GC-502',phone:'07501112233'},
    {gc_code:'GC-501',phone:'07501112233',multiple_values:true},
    {gc_code:'GC-501',phone:'\u200f+971 (50) 123-4567'},
  ]})
  ok('phone import never joins fragments, accepts a formula, or classifies only the start of a cell',
    messy.body.rows.map(x=>x.status).join() === 'invalid_phone,invalid_phone,invalid_phone,invalid_gc,multiple_values,new'
    && messy.body.rows[5].phone === '+971501234567' && !fixtures.__writes.length)

  // Save only the exact preview the operator inspected, including the contact on file.
  const phones = (data) => post('super_admin', 'import_phones', data)
  const preview = await phones({ rows, overwrite:true })
  const savePhones = { rows, apply:true, overwrite:true, review_id:preview.body.review_id }
  ok('phone review returns a revision without internal directory state', /^[a-f0-9]{64}$/.test(savePhones.review_id)
    && preview.body.rows.every(row => !('_before' in row) && !('auth_user_id' in row)))
  for (const [name, edit] of [
    ['missing review', {review_id:null}], ['overwrite changed', {overwrite:false}],
    ['row order', {rows:[...rows].reverse()}], ['edited input', {rows:[{...rows[0],phone:'07501112244'},...rows.slice(1)]}],
  ]) {
    const result = await phones({...savePhones,...edit})
    ok('phone import blocks ' + name + ' before any writes', result.status === 409 && !fixtures.__writes.length)
  }
  const first = fixtures.customer_directory[0]
  for (const [field,value] of Object.entries({phone:'+12025550101',whatsapp_phone:'+12025550102',auth_user_id:'new-user',
    id:U(599),gc_code:'GC-0501',is_active:false})) {
    const previous = first[field]
    first[field] = value
    const result = await phones(savePhones)
    first[field] = previous
    ok('phone import stops when ' + field + ' changes after review', result.status === 409 && !fixtures.__writes.length)
  }
  fixtures.customer_directory.push(cust(599,{gc_code:'GC-0501'}))
  const collision = await phones({rows})
  ok('phone import refuses to guess the owner of a normalized code',
    collision.body.rows[0].status === 'ambiguous_gc' && !collision.body.rows[0].customer_id && !fixtures.__writes.length)
  fixtures.customer_directory.pop()
  first.gc_code='GC-0501'
  const padded = await phones({rows})
  ok('phone preview shows the login code including leading zeros', padded.body.rows[0].gc_code==='GC-0501')
  first.gc_code='GC-501'
  r = await phones(savePhones)
  const saves = (fixtures.__writes || []).filter((w) => w.table === 'customer_directory' && w.op === 'update')
  ok('phone import apply saves new and changed numbers only', r.status === 200 && r.body.summary.set === 1 && r.body.summary.changed === 1 && saves.length === 2
    && saves.map((w) => w.v.phone).sort().join() === '+9647501112233,+9647710000000', JSON.stringify({ s:r.body?.summary, saves }))
  ok('phone import apply is audited', (fixtures.__writes || []).some((w) => w.table === 'staff_activity_log' && w.op === 'insert' && w.v.action === 'import_customer_phones'))

  // Invite list: phone normalised, the newest link decides "open", expired links are not open.
  reset()
  fixtures.customer_activation_links = [
    { directory_customer_id:U(503), phone:'+9647709998877', created_at:'2026-12-01T00:00:00Z', expires_at:'2026-12-02T00:00:00Z', used_at:null, revoked_at:null },
    { directory_customer_id:U(502), phone:'+9647501234567', created_at:'2026-12-12T00:00:00Z', expires_at:'2099-01-01T00:00:00Z', used_at:null, revoked_at:null },
  ]
  r = await post('super_admin', 'invites', {})
  const byGc = Object.fromEntries((r.body?.customers || []).map((c) => [c.gc_code, c]))
  ok('invite list normalises phones and link state', r.status === 200 && byGc['GC-502']?.phone === '+9647501234567' && byGc['GC-502']?.invite?.open === true
    && byGc['GC-503']?.invite?.open === false && byGc['GC-501']?.invite === null && byGc['GC-504']?.is_active === false, JSON.stringify(byGc['GC-503']))
  // The same rule as when the customer opens it: a link opens only while its number is still the customer's.
  for (const [what, numbers, open] of [['corrected', { phone:'0770 111 2233' }, false], ['removed', { phone:null }, false],
    ['kept as the second number', { phone:'0770 111 2233', phone2:'0750 123 4567' }, true], ['kept as the WhatsApp number', { phone:null, whatsapp_phone:'0750 123 4567' }, true]]) {
    Object.assign(fixtures.customer_directory.find((c) => c.id === U(502)), { phone:null, phone2:null, whatsapp_phone:null, ...numbers })
    r = await post('super_admin', 'invites', {})
    const invite = (r.body?.customers || []).find((c) => c.gc_code === 'GC-502')?.invite
    ok('the list says whether the link still opens after its number was ' + what, r.status === 200 && invite?.open === open && invite.links === 1
      && invite.expires_at === '2099-01-01T00:00:00Z' && !('phone' in invite), JSON.stringify(invite))
  }

  // Invite: accounts are created where missing, links are single-use hashes, nothing secret is stored or logged.
  reset()
  r = await post('super_admin', 'invite', { ids:[U(501), U(502), U(503), U(504), U(505), U(999), 'not-a-uuid', U(502)] })
  const res = Object.fromEntries((r.body?.results || []).map((x) => [x.gc_code || x.id, x]))
  ok('invite skips customers without phone, inactive, staff accounts and unknown ids', r.status === 200 && r.body.results.length === 6
    && res['GC-501']?.reason === 'no_phone' && res['GC-504']?.reason === 'inactive' && res['GC-505']?.reason === 'staff_account' && res[U(999)]?.reason === 'not_found', JSON.stringify(r.body?.results))
  const inv2 = res['GC-502'], inv3 = res['GC-503']
  const tokenOf = (x) => String(x?.link || '').split('#activate=')[1] || ''
  ok('invite returns a portal activation link for each invited customer', inv2?.status === 'invited' && inv3?.status === 'invited'
    && /^https:\/\/globallcloud\.com\/#activate=[A-Za-z0-9_-]{43}$/.test(inv2.link) && tokenOf(inv2) !== tokenOf(inv3), JSON.stringify([inv2, inv3]))
  ok('invite creates the account only where missing, with a GC login email', inv2.created_account === true && inv3.created_account === false
    && fixtures.__authAdmin.filter((a) => a.op === 'create').length === 1 && fixtures.__authAdmin.find((a) => a.op === 'create').attrs.email === 'gc-502@customers.globall-cloud.internal')
  const linkRows = (fixtures.__writes || []).filter((w) => w.table === 'customer_activation_links' && w.op === 'insert').map((w) => w.v)
  ok('only the SHA-256 of each link is stored, with the phone and a 30-day expiry', linkRows.length === 2 && r.body.expires_in_days === 30
    && linkRows.some((l) => l.token_hash === sha(tokenOf(inv2)) && l.phone === '+9647501234567' && l.auth_user_id === 'auth-1')
    && linkRows.some((l) => l.token_hash === sha(tokenOf(inv3)) && l.auth_user_id === 'u503')
    && linkRows.every((l) => Date.parse(l.expires_at) - Date.parse(l.created_at) === 30 * 86400000), JSON.stringify(linkRows))
  const everything = JSON.stringify(fixtures.__writes)
  ok('no link token is written anywhere', ![inv2, inv3].some((x) => everything.includes(tokenOf(x))))
  const audit = (fixtures.__writes || []).filter((w) => w.table === 'staff_activity_log').map((w) => ({ ...w.v, details: JSON.parse(w.v.details || 'null') }))
  ok('the audit log keeps the last 4 digits of the phone, not the number', audit.some((a) => a.action === 'customer_activation_link_created' && a.details?.phone_end === '4567' && a.details?.gc_code === 'GC-502')
    && !JSON.stringify(audit).includes('+9647501234567'), JSON.stringify(audit.map((a) => a.action)))
  const revokeIdx = (fixtures.__writes || []).findIndex((w) => w.table === 'customer_activation_links' && w.op === 'update' && w.v.revoked_at)
  const insertIdx = (fixtures.__writes || []).findIndex((w) => w.table === 'customer_activation_links' && w.op === 'insert')
  ok('a new link replaces the open one (revoke before insert)', revokeIdx >= 0 && revokeIdx < insertIdx)
  ok('the account created for an invite is never given out (no password in the reply)', !JSON.stringify(r.body).includes('temporary_password') && !JSON.stringify(r.body).includes('"password"'))
  r = await post('super_admin', 'invite', { ids: Array.from({ length: 26 }, (_, i) => U(1000 + i)) })
  ok('invite refuses more than 25 customers per call', r.status === 400, JSON.stringify(r))
  r = await post('super_admin', 'invite', { ids:['x', 'y'] })
  ok('invite refuses calls without valid ids', r.status === 400, JSON.stringify(r))

  // Phone numbers the way people write them. Each is one number, never two readings.
  reset()
  const spelled = async (list) => (await post('super_admin', 'import_phones', { rows: list.map((phone) => ({ gc_code:'GC-501', phone })) })).body.rows.map((x) => x.status === 'invalid_phone' ? 'refused' : x.phone)
  { const got = await spelled(['+964 0750 123 4567', '96407501234567', '00964 0750 1234567', '+964 (0)750 123 4567', '9647501234567', '7501234567'])
    ok('an Iraqi number with both the country code and the 0 is read as one number', got.every((x) => x === '+9647501234567'), JSON.stringify(got)) }
  { const got = await spelled(['501234567', '+971 050 123 4567', '9710501234567', '0501234567'])
    ok('a UAE number without its 0, or with one too many, is read as one number', got.every((x) => x === '+971501234567'), JSON.stringify(got)) }
  { const got = await spelled(['512345', '5012345678', '+96407501234', '+964750123456', '+96475012345678', '964075012345678', '+9640', '0964750123456'])
    ok('a number with a digit too few or too many is refused', got.every((x) => x === 'refused'), JSON.stringify(got)) }

  // The short list: customers who have goods and never used an account.
  const day = (n) => new Date(Date.now() - n * 86400000).toISOString()
  const L = (n, status, origin = 'dubai') => ({ id:U(9000 + n), status, origin })
  const line = (n, who, load, extra) => ({ id:U(8000 + n), directory_customer_id: who === null ? null : U(who), load_id:U(9000 + load), pieces:0, physical_boxes:extra.boxes ?? 0, shared:0, expected:0, scanned:0,
    erbil_arrived_at:null, delivered_at:null, created_at:day(n), ...extra })
  const withGoods = () => {
    fixtures.customer_directory = [
      cust(501, { phone:'0750 111 0001' }), cust(502, { phone:'0750 111 0002', auth_user_id:'u502' }), cust(503, { phone:'0750 111 0003', auth_user_id:'u503' }),
      cust(504, { phone:'0750 111 0004', auth_user_id:'u504' }), cust(505, { phone:'0750 111 0005', is_active:false }), cust(506, { phone:'0750 111 0006' }),
      cust(507), cust(508, { phone:'0750 111 0009' }), cust(509, { phone:'0750 111 0009' }), cust(510, { phone:'0750 111 0010' }),
    ]
    fixtures.__authUsers = { u502:{ id:'u502' }, u503:{ id:'u503', last_sign_in_at:day(2) }, u504:{ id:'u504' } }
    fixtures.customer_activation_links = [
      { directory_customer_id:U(504), phone:'+9647501110004', created_at:day(9), expires_at:day(2), used_at:day(8), revoked_at:null },
      { directory_customer_id:U(502), phone:'+9647501110002', created_at:day(1), expires_at:day(-6), used_at:null, revoked_at:null },
    ]
    fixtures.cargo_loads = [L(1, 'receiving'), L(2, 'shipped'), L(3, 'arrived'), L(4, 'closed'), L(5, 'receiving', 'china'), L(6, 'shipped', 'usa')]
    fixtures.gc_erbil_receipt_lines = [
      line(1, 501, 3, { expected:129, boxes:129, scanned:129, erbil_arrived_at:day(1) }), line(2, 501, 2, { expected:12, boxes:12 }), line(3, 501, 2, { pieces:7 }), line(4, 501, 1, { expected:3, boxes:3 }),
      line(5, 501, 4, { expected:5, boxes:5, scanned:5, delivered_at:day(30), erbil_arrived_at:day(31) }),
      line(6, 502, 3, { expected:4, boxes:4, scanned:1 }),                       // counted in Erbil from the first scan, as on the customer's own page
      line(7, 503, 3, { expected:1 }), line(8, 504, 3, { expected:1 }),         // signed in before; used a link
      line(9, 505, 3, { expected:1 }), line(10, null, 3, { expected:1 }),       // inactive; goods without a customer
      line(11, 506, 4, { expected:2, delivered_at:day(91) }),                   // handed over long ago
      // Two kinds in one carton: it counts on one line (boxes), the others only name it (shared).
      line(12, 507, 1, { expected:7, boxes:7 }), line(16, 507, 1, { expected:3, boxes:2, shared:1 }), line(17, 507, 1, { expected:2, shared:2 }),
      // The line that counts the carton is handed over, the other kind is still here: so is the carton.
      line(18, 507, 3, { expected:1, boxes:1, scanned:1, erbil_arrived_at:day(6), delivered_at:day(5) }), line(19, 507, 3, { expected:1, shared:1, scanned:1, erbil_arrived_at:day(6) }), line(20, 507, 3, { expected:1, shared:1, scanned:1, erbil_arrived_at:day(6) }),
      line(21, 507, 4, { expected:2, boxes:2, scanned:2, erbil_arrived_at:day(20) }), line(22, 507, 3, { expected:1, boxes:1, scanned:1, erbil_arrived_at:day(6) }), // more in the same place
      line(13, 508, 4, { expected:8, delivered_at:day(3), created_at:day(0) }), // registered last of all, and already handed over
      line(14, 502, 5, { expected:2 }), line(15, 502, 6, { expected:9 }),
    ]
    const packed = (load, ids, reopened_at = null) => ({ id:'p' + ids.join(), load_id:U(9000 + load), item_id:U(8000 + ids[0]), item_ids:ids.map((n) => U(8000 + n)), reopened_at })
    fixtures.cargo_packed_cartons = [packed(1, [12, 16, 17]), packed(1, [16, 17]), packed(3, [18, 19, 20]), packed(3, [18, 22], day(6)), packed(2, [2])]
    fixtures.__writes = []; fixtures.__authAdmin = []; fixtures.__timeRanges = true
  }
  for (const who of ['admin', 'operations', 'warehouse']) { withGoods(); r = await post(who, 'invites', { with_goods:true }); ok(`the short list is Super Admin only (${who} -> 403)`, r.status === 403 && !JSON.stringify(r.body).includes('GC-501'), JSON.stringify(r)) }
  withGoods(); r = await post('super_admin', 'invites', { with_goods:true })
  const short = r.body?.customers || []
  ok('the short list has only active customers with goods and no used account; what is still with us comes first, the newest first',
    r.status === 200 && short.map((c) => c.gc_code).join() === 'GC-501,GC-502,GC-507,GC-508', JSON.stringify(short.map((c) => c.gc_code)))
  ok('each customer has their goods by exact place, in cartons, and in pieces when a line has no cartons',
    JSON.stringify(short[0]?.goods) === JSON.stringify([{ place:'erbil', cartons:129, pieces:0 }, { place:'way', cartons:12, pieces:7 }, { place:'dubai', cartons:3, pieces:0 }, { place:'delivered', cartons:5, pieces:0 }])
    && JSON.stringify(short[1]?.goods) === JSON.stringify([{ place:'erbil', cartons:4, pieces:0 }, { place:'way', cartons:9, pieces:0 }, { place:'china', cartons:2, pieces:0 }]), JSON.stringify(short.map((c) => c.goods)))
  ok('a carton with several kinds of goods is one carton, where it is',
    JSON.stringify(short[2]?.goods) === JSON.stringify([{ place:'erbil', cartons:4, pieces:0 }, { place:'dubai', cartons:9, pieces:0 }, { place:'delivered', cartons:1, pieces:0 }]), JSON.stringify(short[2]?.goods))
  ok('the short list carries the state the button needs', short[1]?.has_account === true && short[1].invite?.open === true && short[2]?.phone === null && short[0]?.has_account === false && short[0].invite === null)
  ok('a number of a customer outside the short list still counts as shared', short[3]?.shared_phone === true && short[0]?.shared_phone === false, JSON.stringify(short[3]))
  ok('the short list writes nothing and gives no Auth details away', !fixtures.__writes.length && !/last_sign_in|auth_user_id|u502/.test(JSON.stringify(r.body)))
  {
    const mixed=fixtures.gc_erbil_receipt_lines.find(l=>l.id===U(8004))
    const original={...mixed}
    Object.assign(mixed,{physical_boxes:5,pieces:15})
    const goods=async()=>(await post('super_admin','invites',{with_goods:true})).body.customers[0].goods.find(g=>g.place==='dubai')
    const separate=await goods()
    mixed.packed_parcels=15
    const packed=await goods()
    ok('loose pieces count alongside boxes, sealed contents are not additional units',separate.cartons===5&&separate.pieces===15&&packed.cartons===5&&!packed.pieces)
    Object.assign(mixed,original,{packed_parcels:0})
  }
  // The home page of the console asks with a GET: opening a page only reads.
  const listed = JSON.stringify(r.body), home = 'account-admin/?kind=customer&with_goods=1'
  r = await call(aa, 'super_admin', home)
  ok('the home page reads the same short list with a GET', r.status === 200 && JSON.stringify(r.body) === listed && !fixtures.__writes.length, JSON.stringify(r).slice(0, 300))
  {
    fixtures.__rpc=[]
    fixtures.__rpcResults={gc_invite_photo_counts_v1:{[U(501)]:{photos:2,booked:2,path:'never-shared'},[U(502)]:{photos:1,booked:3}}}
    const options={with_goods:true,with_photos:true}
    const denied=await post('admin','invites',options)
    ok('only Super Admin can request photo coverage for invitations',denied.status===403&&!fixtures.__rpc.length)
    const review=await post('super_admin','invites',options)
    const owners=fixtures.__rpc.at(-1)?.args?.p_customers
    ok('only eligible directory IDs in the staff check, no photos, paths or sign-in data',
      owners?.includes(U(501))&&!owners.includes(U(503))&&!owners.includes(U(504))&&
      JSON.stringify(review.body.customers[0].gallery)===JSON.stringify({photos:2,booked:2})&&
      !review.body.customers[1].gallery&&!JSON.stringify(review.body).includes('never-shared')&&!fixtures.__writes.length)
    fixtures.__rpcErrors={gc_invite_photo_counts_v1:{message:'offline'}}
    ok('missing gallery does not block ordinary onboarding',JSON.stringify((await post('super_admin','invites',options)).body)===listed)
    delete fixtures.__rpcErrors
    delete fixtures.__rpcResults
  }
  for (const who of ['admin', 'accountant', 'operations', 'warehouse']) { withGoods(); r = await call(aa, who, home); ok(`reading the short list with a GET is Super Admin only (${who} -> 403)`, r.status === 403 && !JSON.stringify(r.body).includes('GC-501') && !fixtures.__authAdmin.length, JSON.stringify(r).slice(0, 300)) }
  for (const path of ['account-admin/?kind=customer', 'account-admin/?kind=customer&with_goods=0']) {
    withGoods(); r = await call(aa, 'super_admin', path)
    ok('any other GET for customers answers as before: ' + path, r.status === 200 && Array.isArray(r.body.items) && !('customers' in r.body) && !fixtures.__authAdmin.length, JSON.stringify(r).slice(0, 300))
  }
  // The database and Auth answer in pages of 1,000: the last carton and the last account count like the first.
  withGoods()
  fixtures.gc_erbil_receipt_lines = Array.from({ length:2300 }, (_, n) => line(n + 1, n < 2299 ? 501 : 503, 1, { expected:1, boxes:1 }))
  fixtures.__authUsers = { ...Object.fromEntries(Array.from({ length:1200 }, (_, n) => ['x' + n, { id:'x' + n }])), u503:{ id:'u503', last_sign_in_at:day(2) } }
  r = await post('super_admin', 'invites', { with_goods:true })
  ok('more than 1,000 lines and more than 1,000 accounts are read to the end', JSON.stringify(r.body?.customers?.map((c) => [c.gc_code, c.goods])) === JSON.stringify([['GC-501', [{ place:'dubai', cartons:2299, pieces:0 }]]]), JSON.stringify(r.body?.customers?.map((c) => [c.gc_code, c.goods])))
  withGoods()
  for (const data of [{}, { with_goods:'yes' }]) {
    r = await post('super_admin', 'invites', data)
    ok('without with_goods the list of all customers is the one of before ' + JSON.stringify(data), r.body.customers.length === 10 && !r.body.customers.some((c) => 'goods' in c) && !fixtures.__authAdmin.some((a) => a.op === 'list'))
  }
  fixtures.__dbError = 'gc_erbil_receipt_lines'; r = await post('super_admin', 'invites', { with_goods:true })
  ok('a list that cannot be read is an error, not an empty list', r.status === 500 && !('customers' in r.body), JSON.stringify(r)); delete fixtures.__dbError
  fixtures.__authAdminError = 'auth down'; r = await post('super_admin', 'invites', { with_goods:true })
  ok('without the sign-in facts the list is an error too, so nobody is taken for a customer without an account', r.status === 500, JSON.stringify(r)); delete fixtures.__authAdminError

  // A new link for a customer who already chose a password once: only one at a time, reviewed and asked for by name.
  const seen = async (n) => { const c = (await post('super_admin', 'invites', {})).body.customers.find((x) => x.id === U(n)); return { id:c.id, gc_code:c.gc_code, phone:c.phone, has_account:c.has_account, last_link_at:c.invite?.last_sent_at ?? null } }
  withGoods()
  const known = await seen(504), other = await seen(501)
  for (const [name, data] of [['without renew', { ids:[U(504)], review:[known] }], ['without a review', { ids:[U(504)], renew:true }], ['with a second customer', { ids:[U(504), U(501)], review:[known, other], renew:true }], ['with renew as text', { ids:[U(504)], review:[known], renew:'yes' }]]) {
    r = await post('super_admin', 'invite', data)
    ok('an account in use gets no new link ' + name, r.body.results.find((x) => x.id === U(504))?.reason === 'already_activated' && !fixtures.__writes.some((w) => w.v?.directory_customer_id === U(504)), JSON.stringify(r.body))
  }
  fixtures.__writes = []
  r = await post('super_admin', 'invite', { ids:[U(504)], review:[{ ...known, phone:'+9647509999999' }], renew:true })
  ok('a renewed link is refused when the number changed since the list was read', r.body.results[0].reason === 'recipient_changed' && !fixtures.__writes.length, JSON.stringify(r.body))
  r = await post('super_admin', 'invite', { ids:[U(504)], review:[known], renew:true })
  { const log = fixtures.__writes.filter((w) => w.table === 'staff_activity_log').map((w) => JSON.parse(w.v.details))
    ok('one reviewed customer gets a new link and the log says that it was renewed', r.body.results[0].status === 'invited' && r.body.results[0].created_account === false && log.length === 1 && log[0].renewed === true
      && fixtures.__writes.filter((w) => w.table === 'customer_activation_links' && w.op === 'insert').length === 1, JSON.stringify({ r:r.body, log })) }
  withGoods(); r = await post('super_admin', 'invite', { ids:[U(501)], review:[await seen(501)], renew:true })
  ok('renew changes nothing for a customer without a used account', r.body.results[0].status === 'invited' && r.body.results[0].created_account === true && !fixtures.__writes.filter((w) => w.table === 'staff_activity_log').some((w) => /renewed/.test(w.v.details)), JSON.stringify(r.body))
  delete fixtures.cargo_loads; delete fixtures.gc_erbil_receipt_lines; delete fixtures.__timeRanges
  fixtures.customer_directory = saved.dir; fixtures.customer_activation_links = saved.links; fixtures.__authUsers = saved.users
  fixtures.__writes = []; fixtures.__authAdmin = []
}

// ---- customer-activate: public single-use link
{
  const { createHash } = await import('node:crypto')
  const sha = (v) => createHash('sha256').update(v).digest('hex')
  const ca = await load('customer-activate')
  // Check the preflight that a real browser sends before a JSON POST.
  for (const origin of ['https://globallcloud.com', 'https://globall-cloud.pages.dev', 'https://unrelated.example']) {
    const response = await ca(new Request('https://x.test/functions/v1/customer-activate', {
      method: 'OPTIONS', headers: { origin, 'access-control-request-method':'POST', 'access-control-request-headers':'apikey,content-type' },
    }))
    const allow = response.headers.get('access-control-allow-origin')
    ok('customer activation CORS '+origin, origin.endsWith('.example')
      ? response.status===403 && !allow
      : response.status===204 && allow===origin && response.headers.get('vary')==='Origin' &&
        response.headers.get('access-control-allow-methods')?.includes('POST') &&
        ['apikey','content-type'].every(header=>response.headers.get('access-control-allow-headers')?.includes(header)))
  }
  const saved = { dir: fixtures.customer_directory, links: fixtures.customer_activation_links, rpc: fixtures.__rpcResults, users: fixtures.__authUsers }
  const T = (c) => c.repeat(43)
  const post = (body, origin = 'https://globall-cloud.pages.dev') => call(ca, '', 'customer-activate', { method:'POST', headers:{ 'content-type':'application/json', origin }, body: JSON.stringify(body) })
  const reset = () => {
    fixtures.customer_directory = [
      { id:'c1', code:'GC-700', gc_code:'GC-700', name:'Hemin', phone:'0750 700 0700', phone2:null, whatsapp_phone:null, auth_user_id:'auth-700', is_active:true },
      { id:'c2', code:'GC-701', gc_code:'GC-701', name:'Off', phone:'0750 700 0701', phone2:null, whatsapp_phone:null, auth_user_id:'auth-701', is_active:false },
    ]
    const link = (id, token, extra) => ({ id, directory_customer_id:'c1', auth_user_id:'auth-700', token_hash:sha(token), phone:'+9647507000700', expires_at:'2099-01-01T00:00:00Z', used_at:null, revoked_at:null, ...extra })
    fixtures.customer_activation_links = [
      link('l-ok', T('a')), link('l-used', T('b'), { used_at:'2026-12-01T00:00:00Z' }), link('l-old', T('c'), { revoked_at:'2026-12-01T00:00:00Z' }),
      link('l-exp', T('d'), { expires_at:'2026-01-01T00:00:00Z' }), link('l-other', T('e'), { auth_user_id:'auth-999' }), link('l-off', T('f'), { directory_customer_id:'c2', auth_user_id:'auth-701' }),
    ]
    fixtures.__rpcResults = { consume_public_message_rate_limit: true }
    fixtures.__authUsers = { 'auth-700': { id:'auth-700', email:'gc-700@customers.globall-cloud.internal' } }
    fixtures.__writes = []; fixtures.__authAdmin = []; fixtures.__signIns = []; delete fixtures.__authAdminError; delete fixtures.__signInError
  }
  reset()
  let r = await post({ action:'peek', token:T('a') }, 'https://evil.example')
  ok('customer-activate refuses other origins', r.status === 403)
  r = await post({ action:'peek', token:T('a') }, 'https://globallcloud.com')
  ok('activation opens on the canonical invite host without consuming the link',
    r.status===200 && r.body.gc_code==='GC-700' && !fixtures.__writes.length && !fixtures.__authAdmin.length)
  r = await post({ action:'peek', token:T('a') })
  ok('peek shows the GC code and name of a valid link', r.status === 200 && r.body.gc_code === 'GC-700' && r.body.name === 'Hemin' && !('auth_user_id' in r.body), JSON.stringify(r))
  for (const [t, code, status] of [['b','link_used',410], ['c','link_replaced',410], ['d','link_expired',410], ['e','link_invalid',404], ['f','link_invalid',404], ['z','link_invalid',404]]) {
    r = await post({ action:'peek', token:T(t) })
    ok(`peek: ${code} (${t})`, r.status === status && r.body.code === code, JSON.stringify(r))
  }
  // The link went to one number. Corrected or removed since, whoever has the old message gets nothing.
  for (const [what, numbers] of [['corrected', { phone:'0770 111 2233' }], ['removed', { phone:null }], ['corrected to one that is not complete', { phone:'0750 700' }]]) {
    reset(); Object.assign(fixtures.customer_directory[0], numbers)
    r = await post({ action:'peek', token:T('a') })
    ok('a link that went to a number since ' + what + ' shows nothing and asks for a new one', r.status === 410 && r.body.code === 'link_expired'
      && !JSON.stringify(r.body).includes('GC-700') && !JSON.stringify(r.body).includes('Hemin'), JSON.stringify(r))
    r = await post({ action:'set', token:T('a'), password:'hawler27' })
    const links = (fixtures.__writes || []).filter((w) => w.table === 'customer_activation_links' && w.op === 'update').map((w) => w.v)
    ok('and sets no password, signs nobody in and does not count as used (' + what + ')', r.status === 410 && r.body.code === 'link_expired'
      && !fixtures.__authAdmin.length && !fixtures.__signIns.length && links.at(-1)?.used_at === null, JSON.stringify({ r, links }))
  }
  for (const [what, numbers] of [['the same number in another spelling', { phone:'٠٧٥٠ ٧٠٠ ٠٧٠٠' }], ['now the second number', { phone:'0770 111 2233', phone2:'+964 750 700 0700' }],
    ['the WhatsApp number', { phone:'0770 111 2233', whatsapp_phone:'9647507000700' }]]) {
    reset(); Object.assign(fixtures.customer_directory[0], numbers)
    r = await post({ action:'peek', token:T('a') })
    ok('a link still opens when its number is ' + what, r.status === 200 && r.body.gc_code === 'GC-700', JSON.stringify(r))
    r = await post({ action:'set', token:T('a'), password:'hawler27' })
    ok('and sets the password (' + what + ')', r.status === 200 && r.body.session && fixtures.__authAdmin.some((a) => a.op === 'update'), JSON.stringify(r))
  }
  // Refused after the claim: a link nobody used must not stand as used in the staff list.
  for (const t of ['e', 'f']) {
    reset()
    r = await post({ action:'set', token:T(t), password:'hawler27' })
    const links = (fixtures.__writes || []).filter((w) => w.table === 'customer_activation_links' && w.op === 'update').map((w) => w.v)
    ok('a link of another account or an inactive customer is released again (' + t + ')', r.status === 404 && r.body.code === 'link_invalid'
      && !fixtures.__authAdmin.length && links.at(-1)?.used_at === null, JSON.stringify({ r, links }))
  }
  reset()
  r = await post({ action:'peek', token:'short' })
  ok('a malformed token is refused before any lookup', r.status === 404 && r.body.code === 'link_invalid')
  r = await post({ action:'set', token:T('a'), password:'hawler7' })
  ok('set refuses 7 characters and keeps the link', r.status === 400 && r.body.code === 'short_password' && /at least 8 characters/.test(r.body.error) && !(fixtures.__writes || []).length, JSON.stringify(r))
  r = await post({ action:'set', token:T('a'), password:'hawler27' })
  ok('set accepts 8 characters', r.status === 200 && r.body.ok === true && fixtures.__authAdmin.find((a) => a.op === 'update')?.attrs.password === 'hawler27', JSON.stringify(r))
  reset()
  r = await post({ action:'set', token:T('a'), password:'x'.repeat(129) })
  ok('set refuses a password over 128 characters', r.status === 400 && r.body.code === 'long_password')
  r = await post({ action:'set', token:T('a'), password:'  gc-700     ' })
  const releases = (fixtures.__writes || []).filter((w) => w.table === 'customer_activation_links' && w.op === 'update' && w.v.used_at === null)
  ok('set refuses the GC code as password and releases the link', r.status === 400 && r.body.code === 'weak_password' && releases.length === 1 && !fixtures.__authAdmin.some((a) => a.op === 'update'), JSON.stringify(r))
  reset()
  r = await post({ action:'set', token:T('a'), password:'  My Strong Pass 2026 ' })
  const claim = (fixtures.__writes || []).find((w) => w.table === 'customer_activation_links' && w.op === 'update' && w.v.used_at)
  const upd = fixtures.__authAdmin.find((a) => a.op === 'update')
  ok('set claims the link, sets the exact password and returns a session', r.status === 200 && r.body.ok === true && r.body.session?.access_token === 'at:gc-700@customers.globall-cloud.internal'
    && claim && upd?.id === 'auth-700' && upd.attrs.password === '  My Strong Pass 2026 ' && fixtures.__signIns[0]?.password === '  My Strong Pass 2026 ', JSON.stringify(r))
  const { session: _session, ...reply } = r.body
  ok('set reply carries no user id or email besides the session', !JSON.stringify(reply).includes('auth-700') && !JSON.stringify(reply).includes('@customers'), JSON.stringify(reply))
  r = await post({ action:'set', token:T('b'), password:'Another Strong 1' })
  ok('set on a used link says so', r.status === 410 && r.body.code === 'link_used' && !fixtures.__authAdmin.filter((a) => a.op === 'update').slice(1).length, JSON.stringify(r))
  reset(); fixtures.__authAdminError = 'Password should contain at least one character of each'
  r = await post({ action:'set', token:T('a'), password:'aaaaaaaaaaaaaa' })
  ok('a password Auth rejects releases the link and says weak_password', r.status === 400 && r.body.code === 'weak_password'
    && (fixtures.__writes || []).some((w) => w.table === 'customer_activation_links' && w.op === 'update' && w.v.used_at === null), JSON.stringify(r))
  ok('and does not call it well known', !('reason' in r.body), JSON.stringify(r))
  reset(); fixtures.__authAdminError = 'Password is known to be weak and easy to guess, please choose a different one.'
  r = await post({ action:'set', token:T('a'), password:'welcome123456' })
  ok('a password from the list of leaked ones is refused with its real reason', r.status === 400 && r.body.code === 'weak_password' && r.body.reason === 'known'
    && (fixtures.__writes || []).some((w) => w.table === 'customer_activation_links' && w.op === 'update' && w.v.used_at === null), JSON.stringify(r))
  reset(); fixtures.__signInError = 'temporarily unavailable'
  r = await post({ action:'set', token:T('a'), password:'My Strong Pass 2026' })
  ok('if the session cannot be made the password is still set (sign in with GC code)', r.status === 200 && r.body.session === null && r.body.gc_code === 'GC-700')
  reset(); fixtures.__rpcResults = { consume_public_message_rate_limit: false }
  r = await post({ action:'peek', token:T('a') })
  ok('customer-activate is rate limited', r.status === 429 && r.body.code === 'rate_limited')
  const keys = (fixtures.__rpc || []).filter((x) => x.name === 'consume_public_message_rate_limit').map((x) => x.args)
  ok('rate-limit keys are hashed, never the raw IP or token', keys.length > 0 && keys.every((a) => /^[0-9a-f]{64}$/.test(a.p_key_hash) && a.p_window_seconds === 600 && a.p_max_requests <= 30))
  fixtures.customer_directory = saved.dir; fixtures.customer_activation_links = saved.links; fixtures.__rpcResults = saved.rpc; fixtures.__authUsers = saved.users
  fixtures.__writes = []; fixtures.__authAdmin = []; delete fixtures.__authAdminError; delete fixtures.__signInError
}

// Directory listings have no sign-in, role or account mutation routes.
{
  const directory = await load('staff-directory')
  const saved = { ...fixtures }
  fixtures.staff = [staff('super_admin'),staff('admin'),{...staff('super_admin'),id:'paused',active:false}]
  fixtures.__authAdmin = []
  fixtures.__writes = []
  for (const who of ['admin','super_admin']) {
    for (const action of ['reset_password','create_staff','update_staff','set_active']) {
      const res=await call(directory,who,'staff-directory',{method:'POST',
        headers:{'content-type':'application/json'},body:JSON.stringify({action,data:{staff_id:'admin'}})})
      ok('read-only directory refuses '+action+' for '+who,res.status===405,'HTTP '+res.status)
    }
  }
  const paused=await call(directory,'paused','staff-directory')
  ok('inactive directory caller refused',paused.status===403)
  ok('staff directory refusals precede writes and privileged Auth calls',!fixtures.__authAdmin.length&&!fixtures.__writes.length)
  Object.assign(fixtures,saved)
}

// ---- retired stubs
for (const n of ['rapid-responder','staff-v5-data']) { h = await load(n); const res = await h(new Request('https://x.test/f',{headers:{Authorization:'Bearer x'}})); const b = await res.json(); ok(`${n} returns 410`, res.status===410 && b.code==='endpoint_retired') }
fs.rmSync(OUT, { recursive: true, force: true })
console.log(failc ? `${failc} staff-function behaviour check(s) failed (${pass} passed)` : `Staff function behaviour: ${pass} checks passed`)
process.exit(failc ? 1 : 0)
