import {linkAssurance} from './support/assurance.mjs'
// Exercise finance-control against in-memory tables only. Use the deployed
// handler, including its independent staff check and read-only contract.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'
import { fixtures } from './support/supabase-client-stub.mjs'

const env = { SUPABASE_URL:'http://test.invalid', SUPABASE_ANON_KEY:'anon-key', SUPABASE_SERVICE_ROLE_KEY:'service-key' }
let handler
globalThis.Deno = {env:{get:key => env[key]},serve:fn => { handler = fn }}
const src = fs.readFileSync(new URL('../supabase/functions/finance-control/index.ts',import.meta.url),'utf8')
const {outputText,diagnostics} = ts.transpileModule(src,{reportDiagnostics:true,compilerOptions:{target:'ES2022',module:'ES2022'}})
assert.equal(diagnostics.length,0)
const stub = new URL('./support/supabase-client-stub.mjs',import.meta.url).href
const js = linkAssurance(outputText).replace('npm:@supabase/supabase-js@2',stub)
const {reportPeriod,summarize} = await import('data:text/javascript;base64,'+Buffer.from(js).toString('base64'))
const get = async (token,query='',method='GET') => {
  globalThis.__token = token
  return handler(new Request('https://finance.test/'+query,{method,headers: token ? {Authorization:'Bearer '+token} : {}}))
}
fixtures.staff = ['warehouse','operations','driver','finance','admin','super_admin','accountant'].map(role => ({id:role,role,is_active:true}))
fixtures.staff.push({id:'inactive',role:'admin',is_active:false})
assert.equal((await get('')).status,401)
for (const denied of ['inactive','warehouse','operations','driver','customer']) {
  for (const query of ['', '?month=2026-12']) assert.equal((await get(denied,query)).status,403)
}
assert.equal((await get('admin','','POST')).status,405)
for (const month of ['','2026-13','2026-00','2026-01-01','new']) assert.equal((await get('admin','?month='+month)).status,400)
assert.deepEqual(reportPeriod('2024-02'),{month:'2024-02',from:'2024-01-31T21:00:00.000Z',until:'2024-02-29T21:00:00.000Z'})
assert.equal(reportPeriod('2026-12').until,'2026-12-31T21:00:00.000Z')
const start = '2026-11-30T21:00:00'
const end = '2026-12-31T21:00:00'
fixtures.__timeRanges = true
fixtures.exchange_rates = [
  {base_currency:'USD',quote_currency:'IQD',rate:2000,is_active:false},
  {base_currency:'USD',quote_currency:'IQD',rate:1500,is_active:true},
  {base_currency:'AED',quote_currency:'USD',rate:0.25,is_active:true},
]
const shipment = {customer_gc_code:'GC-123',origin_key:'dubai',dest_key:'hawler',transport_mode:'air',created_at:start,weight_kg:4,carton_count:1}
fixtures.shipments = [
  {...shipment,id:'dinars',currency:'IQD',total_amount:150000,paid_amount:30000},
  {...shipment,id:'dollars',currency:'USD',total_amount:50,paid_amount:55},
  {...shipment,id:'dirhams',currency:'AED',total_amount:20,paid_amount:20},
  {...shipment,id:'archived',currency:'USD',total_amount:10000,paid_amount:10,archived_at:start},
  {...shipment,id:'next',currency:'USD',total_amount:45,paid_amount:45,created_at:end},
]
const tx = {gc_code:'GC-123', created_at:start}
fixtures.finance_transactions = [
  {...tx, id:1,type:'customer_charge',amount_usd:25},
  {...tx, id:2,type:'customer_payment',amount_usd:20},
  {...tx, id:3,type:'income',amount_usd:8},
  {...tx, id:4,type:'expense',amount_usd:3},
  {...tx, id:5,type:'income',amount_usd:8000,reference:'TEST-FIN-INC-001',gc_code:'GC-TEST-001'},
  {...tx, id:6,type:'income',amount_usd:1,reference:'TEST-FIN-INC-001'},
]
fixtures.company_cost_entries = [{id:'a',currency:'USD',amount:7,occurred_at:start+'.000Z'}]
fixtures.company_costs = [{id:'b',amount_iqd:15000,occurred_at:start+'.000Z'}]
fixtures.cargo_customer_balances = [{customer_key:'c',due_usd:150}]
fixtures.customer_directory = [{id:'p',name:'Customer',gc_code:'GC-123'}]
for (const role of ['finance','accountant','super_admin','admin']) {
  const result = await get(role)
  assert.equal(result.status,200)
  assert.match(result.headers.get('cache-control'),/no-store/)
  const data = await result.json()
  assert.equal(data.transactions.length,6)
  assert.equal(data.summary.transaction_count,5)
  assert.equal(data.summary.revenue_usd,200)
  assert.equal(data.summary.collected_usd,125)
  assert.equal(data.summary.outstanding_usd,80)
  assert.equal(data.customers[0].account_balance,85)
  assert.equal(data.cargo_accounts[0].due_usd,150)
  assert.equal(data.summary.profit_usd,189)
  assert.deepEqual(data.summary.revenue_by_currency,{IQD:150000,USD:95,AED:20})
}
const monthly = await (await get('admin','?month=2026-12')).json()
assert.equal(monthly.summary.shipment_count,3)
assert.equal(monthly.summary.revenue_usd,155)
assert.equal(monthly.summary.profit_usd,144)
assert.equal(monthly.summary.expense_usd,20)
assert.equal(monthly.summary.other_income_usd,9)
assert.equal(monthly.routes[0].revenue_usd,155)
assert.equal(monthly.modes[0].weight_kg,12)
for (const field of ['cash_entries','loans','customers','transactions','cargo_accounts']) assert.equal(field in monthly,false)
const unmapped = summarize(fixtures.shipments.slice(0,2),[],[],[{amount:1,currency:'CNY'}],[],true)
assert.equal(unmapped.summary.revenue_usd,null)
assert.equal(unmapped.customers[0].account_balance,null)
assert.equal(unmapped.summary.operating_cost_usd,null)
assert.equal(unmapped.summary.profit_usd,null)
assert.deepEqual(unmapped.missing_rates,['CNY','IQD'])
const credit = summarize([], [{...tx,type:'customer_payment',amount_usd:250}],[],[],[],true).customers[0]
assert.equal(credit.account_balance,0)
assert.equal(credit.credit_usd,250)
// December activity uses the load opening time in Erbil and the actual day
// of a receipt. Never assign a transfer across loads or reuse invoice totals.
fixtures.cargo_loads = [
  {id:'early',opened_at:'2026-11-30T20:59:59.000Z',origin:'usa',mode:'air'},
  {id:'land',opened_at:'2026-11-30T21:00:00.000Z',origin:'dubai',mode:'land'},
  {id:'sea',opened_at:'2026-12-31T20:59:59.999Z',origin:'china',mode:'sea'},
  {id:'later',opened_at:'2026-12-31T21:00:00.000Z',origin:'china',mode:'sea'},
  {id:'empty',opened_at:'2026-12-01T03:00:00.000Z',origin:'china',mode:'air'},
]
fixtures.gc_erbil_load_totals = [
  {load_id:'early',amount_usd:211},
  {load_id:'land',amount_usd:11.25,weight_kg:2.3,boxes:8,physical_boxes:2},
  {load_id:'sea',amount_usd:7.05,cbm:0.123,boxes:5,physical_boxes:0},
  {load_id:'later',amount_usd:91.45},
]
const verifiedOwner = '00000000-0000-4000-8000-000000000456'
fixtures.cargo_payments = [
  {id:1,received_on:'2026-12-01',amount_usd:5.55,load_id:'early'},
  {id:2,received_on:'2026-12-31',amount_usd:1.25,load_id:null,customer_key:verifiedOwner,directory_customer_id:verifiedOwner,customer_label:'Only receipts'},
  {id:3,received_on:'2026-12-02',amount_usd:55,voided_at:'2026-12-10'},
  {id:4,received_on:'2027-01-01',amount_usd:2.12,customer_key:'c'},
]
fixtures.__page = (table,window,rows,total)=>({data:rows.slice(0,1),count:total,error:null})
const narrow = await (await get('finance')).json()
assert.equal(narrow.load_count,5)
assert.equal(narrow.cargo_accounts.length,2)
assert.equal(narrow.cargo_accounts[1].due_usd,-1.25)
assert.equal(narrow.cargo_accounts[1].customer_key,verifiedOwner)
assert.equal(narrow.cargo_accounts[0].due_usd,150)
assert.equal(narrow.transactions.length,6)
const {load_activity:loads} = await (await get('accountant','?month=2026-12')).json()
assert.deepEqual([loads.loads,loads.receipts,loads.billed_usd,loads.paid_usd],[3,2,18.30,6.80])
assert.equal(loads.routes.find(x=>x.route==='china → hawler').shipments,2)
assert.equal(loads.modes.find(x=>x.mode==='land').cartons,2)
assert.equal(loads.modes.find(x=>x.mode==='sea').cartons,0)
assert.equal(loads.modes.find(x=>x.mode==='sea').volume_cbm,0.123)
assert.equal(loads.modes.find(x=>x.mode==='air').revenue_usd,0)
assert.ok(!JSON.stringify(loads).includes('GC-'))
fixtures.__page = (table,window,rows,total)=>({data:rows,count:table==='cargo_customer_balances'?total+1:total,error:null})
assert.equal((await (await get('finance')).json()).cargo_accounts,null)
delete fixtures.__page
fixtures.__dbError = 'gc_erbil_load_totals'
assert.equal((await get('admin','?month=2026-12')).status,503)
fixtures.__dbError = 'cargo_payments'
assert.equal((await get('admin','?month=2026-12')).status,503)
fixtures.__dbError = 'company_costs'
const incomplete = await (await get('admin')).json()
assert.equal(incomplete.costs_available,false)
assert.equal(incomplete.summary.profit_usd,null)
fixtures.__dbError = 'shipments'
const failed = await get('admin')
assert.equal(failed.status,503)
assert.doesNotMatch(await failed.text(),/secret_table/)
delete fixtures.__dbError
fixtures.finance_transactions = Array.from({length:1025},(_,i) => ({...tx,id:i,type:'income',amount_usd:0.01}))
const paged = await (await get('finance')).json()
assert.equal(paged.transactions.length,1025)
assert.equal(paged.summary.other_income_usd,10.25)
assert.deepEqual(fixtures.__writes || [],[])
console.log('Finance reports passed for all roles, Erbil months, separate currencies, missing sources, credit, fixtures and 1,025 rows.')

// Public GitHub status may be queried on demand by an active super admin only.
// Responses must contain no job logs, caller info, external URLs or auth headers.
const fetchBefore = globalThis.fetch, nowBefore = Date.now
let now = Date.parse('2026-12-17T21:00:00Z')
Date.now = () => now
const backupQuery = '?backup_status=1'
const workflow = {state:'active',path:'.github/workflows/backup.yml'}
const run = {path:workflow.path,id:951,event:'schedule',head_branch:'Product',created_at:'2026-12-17T20:00:00Z',status:'completed',conclusion:'failure',
  actor:{login:'DO_NOT_LEAK'},html_url:'https://invalid.example.com',message:'DO_NOT_LEAK'}
const jobs = [
  {name:'Back up the database and every file',conclusion:'failure',steps:[{name:'Check the backup settings',conclusion:'failure',details:'DO_NOT_LEAK'}]},
  {name:'Restore drill on a throwaway database',conclusion:'skipped'},
  {name:'Record the result and alert on failure',conclusion:'success'},
]
let history = [run], unavailable = false, skipJobs = false, priorJobs
const calls = []
const base = 'https://api.github.com/repos/AliBlbas/Globall-Cloud/actions/'
globalThis.fetch = async (url,options) => {
  assert.equal(options.method,'GET')
  assert.equal(options.redirect,'error')
  assert.equal(options.signal instanceof AbortSignal,true)
  assert.deepEqual(Object.keys(options.headers).sort(),['Accept','User-Agent'])
  assert.ok(url.startsWith(base))
  const path = url.slice(base.length)
  calls.push(path)
  if (unavailable) return new Response('DO_NOT_LEAK',{status:403})
  if (path==='workflows/backup.yml') return Response.json(workflow)
  if (path==='workflows/backup.yml/runs?branch=Product&per_page=20') return Response.json({workflow_runs:history})
  if (path==='runs/949/jobs' && priorJobs) return Response.json({jobs:priorJobs})
  assert.equal(path,'runs/951/jobs')
  if (skipJobs) return new Response('DO_NOT_LEAK',{status:403})
  return Response.json({jobs})
}
async function status(code=200,advance=true) {
  if (advance) now += 60001
  const r = await get('super_admin',backupQuery)
  assert.equal(r.status,code)
  assert.equal(r.headers.get('cache-control'),'no-store')
  const data = await r.json()
  assert.doesNotMatch(JSON.stringify(data),/DO_NOT_LEAK|invalid\.example|authorization|service-key|super_admin/i)
  return data
}
try {
  for (const role of ['admin','finance','accountant','warehouse','operations','inactive','customer','driver']) {
    assert.equal((await get(role,backupQuery)).status,403)
  }
  assert.equal((await get('super_admin',backupQuery,'POST')).status,405)
  for (const q of ['?backup_status=0',backupQuery+'&month=2026-12',backupQuery+'&backup_status=1',backupQuery+'&url=https://invalid.example.com']) {
    assert.equal((await get('super_admin',q)).status,400)
  }
  assert.equal(calls.length,0)
  const failed = await status()
  assert.equal(failed.state,'failed')
  assert.equal(failed.setup_failed,true)
  assert.equal(failed.enabled,true)
  assert.equal(failed.restore,'skipped')
  assert.equal(failed.run_id,951)
  assert.equal(failed.kind,'backup_status')
  assert.deepEqual(await status(200,false),failed)
  assert.equal((await get('admin',backupQuery)).status,403)
  assert.equal((await get('',backupQuery)).status,401)
  assert.equal(calls.length,3)
  run.conclusion = jobs[0].conclusion = 'success'
  assert.equal((await status()).state,'unverified')
  jobs[1].conclusion = 'success'
  jobs[2].conclusion = 'failure'
  assert.equal((await status()).state,'unverified')
  jobs[2].conclusion = 'success'
  history = [{...run,id:960,head_branch:'Other'},{...run,id:100,created_at:'2026-12-14T00:00:00Z'},run]
  const ok = await status()
  assert.equal(ok.state,'verified')
  assert.equal(ok.setup_failed,false)
  assert.equal(ok.report,'success')
  workflow.state = 'disabled_manually'
  assert.equal((await status()).enabled,false)
  now += 36*3600000
  assert.equal((await status()).state,'stale')
  // The daily workflow is only verified after the last step. Jobs that
  // GitHub has not created yet should not be called skipped or failed.
  run.status = 'queued'
  const beforeQueue = calls.length
  const queued = await status()
  assert.deepEqual([queued.state,queued.backup,queued.restore,queued.report],['running','pending','pending','pending'])
  assert.equal(calls.length-beforeQueue,2)
  run.status = 'in_progress'
  const reportJob = jobs.pop()
  jobs[1].status = 'in_progress'
  jobs[1].steps = [{name:'Restore every file into the throwaway copy',status:'in_progress',private:'DO_NOT_LEAK'}]
  const active = await status()
  assert.deepEqual([active.state,active.backup,active.restore,active.report,active.stage],
    ['running','success','running','pending','restoreFiles'])
  // An earlier attempt can have a terminal conclusion while a rerun is active.
  assert.equal((await status(200,false)).restore,'running')
  jobs[1].steps[0].name = 'DO_NOT_LEAK'
  assert.equal((await status()).stage,undefined)
  skipJobs = true
  const transient = await status()
  assert.deepEqual([transient.state,transient.restore,transient.stage],['running','pending',undefined])
  run.status = 'completed'
  await status(503)
  skipJobs = false
  jobs.push(reportJob)
  assert.equal((await status()).state,'unverified')
  jobs[1].status = 'completed'
  run.conclusion = jobs[1].conclusion = 'failure'
  jobs[1].steps = [{name:'Restore the database into the throwaway copy',conclusion:'failure',status:'completed',details:'DO_NOT_LEAK'}]
  const dbFailed = await status()
  assert.deepEqual([dbFailed.state,dbFailed.backup,dbFailed.restore,dbFailed.report,dbFailed.stage],
    ['failed','success','failure','success','restoreDb'])
  jobs[1].steps[0].name = '__proto__'
  assert.equal((await status()).stage,undefined)
  run.status = 'in_progress'
  reportJob.status = 'in_progress'
  reportJob.steps = [{name:'Add this run to the backup history in R2',status:'in_progress'}]
  const finishing = await status()
  assert.deepEqual([finishing.state,finishing.restore,finishing.report,finishing.stage],['running','failure','running','history'])
  run.status = 'completed'
  run.conclusion = jobs[1].conclusion = 'success'
  reportJob.status = 'completed'
  assert.equal((await status()).stage,undefined)
  // A rerun's original creation time can be much older than the restored copy.
  run.run_attempt=2
  run.conclusion='success'
  run.run_started_at=new Date(now-3601000).toISOString()
  history=[run]
  const testAt=new Date(now-3600000).toISOString()
  const cleanJobs=jobs.map((row,index)=>({...row,run_id:951,run_attempt:2,status:'completed',conclusion:'success',
    started_at:new Date(now-3600000+index*120000).toISOString(),
    completed_at:new Date(now-3600000+index*120000+87000).toISOString()}))
  jobs.splice(0,jobs.length,...cleanJobs)
  const retry=await status()
  assert.equal(retry.state,'verified')
  assert.equal(retry.restored_copy.backed_up_at,testAt)
  assert.equal(retry.restored_copy.restore_seconds,87)
  assert.equal(retry.restored_copy.age_seconds,3660)
  assert.equal(retry.restored_copy.attempt,2)
  jobs[1].run_attempt=1
  assert.equal((await status()).restored_copy,undefined)
  jobs[1].run_attempt=2
  priorJobs=jobs.map(j=>({...j,run_id:949}))
  history=[run,{...run,id:949,run_started_at:testAt,created_at:testAt}]
  run.run_started_at=new Date(now-10000).toISOString()
  run.conclusion='failure'
  jobs[1].conclusion='failure'
  const missed=await status()
  assert.equal(missed.state,'failed')
  assert.equal(missed.restored_copy.run_id,949)
  assert.equal(missed.restore,'failure')
  priorJobs[1].completed_at='invalid'
  assert.equal((await status()).restored_copy,undefined)
  history = []
  assert.equal((await status()).state,'never')
  history = [{...run,id:'951/../../something'},run]
  assert.equal((await status(503)).error,'Backup status unavailable')
  history = [{...run,id:10,head_branch:'Other'}]
  await status(503)
  unavailable = true
  await status(503)
  assert.deepEqual(fixtures.__writes || [],[])
} finally {
  globalThis.fetch = fetchBefore
  Date.now = nowBefore
}
console.log('Backup status passed for access control, credential isolation, stale, skipped, failed, verified and unavailable results.')
