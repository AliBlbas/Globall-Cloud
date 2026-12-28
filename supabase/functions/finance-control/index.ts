import { receiptCredits } from '../_shared/receipt-credits.ts'
import { assuredUser } from '../_shared/assured-user.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'
const ORIGINS=new Set(['https://globallcloud.com', 'https://globall-cloud.pages.dev'])
const ROLES=new Set(['super_admin','admin','accountant','finance'])
const headers=(req:Request)=>({'Content-Type':'application/json; charset=utf-8','Access-Control-Allow-Origin':ORIGINS.has(req.headers.get('origin')||'')?req.headers.get('origin')!:'https://globall-cloud.pages.dev','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info,x-supabase-auth-token','Access-Control-Allow-Methods':'GET,OPTIONS','Access-Control-Max-Age':'86400','Cache-Control':'no-store','Vary':'Origin'})
const json=(req:Request,b:unknown,status=200)=>new Response(JSON.stringify(b),{status,headers:headers(req)})
async function auth(req:Request){
  const url=Deno.env.get('SUPABASE_URL')||'',anon=Deno.env.get('SUPABASE_ANON_KEY')||Deno.env.get('SUPABASE_PUBLISHABLE_KEY')||'',service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||Deno.env.get('SUPABASE_SECRET_KEY')||'',authorization=req.headers.get('Authorization')||''
  if(!url||!anon||!service||!/^Bearer\s+/i.test(authorization))throw Error('Unauthorized')
  const ac=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{headers:{Authorization:authorization}}});const u=await assuredUser(req, ac.auth.getUser());if(u.error||!u.data.user)throw Error('Unauthorized')
  const db=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});const s=await db.from('staff').select('id,role,is_active').eq('id',u.data.user.id).maybeSingle();if(s.error)throw s.error;if(!s.data?.is_active||!ROLES.has(String(s.data.role)))throw Error('Finance permission required');return {db,reader:ac,role:String(s.data.role)}
}

// The live reports have always excluded precisely these three fixtures.
// Keep the original ledger rows visible and out of derived balances.
const isConfirmedFinanceFixture = (row: Row) => row.gc_code === 'GC-TEST-001' &&
  ['TEST-FIN-INC-001', 'TEST-FIN-PAY-001', 'TEST-FIN-EXP-001'].includes(row.reference)
type Row = Record<string, any>
type Range = { from: string, until: string, month: string }
const currency = (row: Row) => String(row.currency || 'USD').trim().toUpperCase()
const exact = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const num = (value: unknown) => {
  const n = Number(value ?? 0)
  if (!Number.isFinite(n)) throw Error('Invalid monetary value')
  return n
}
const add = (a: number | null, b: number | null) => a === null || b === null ? null : a + b
const rounded = (value: number | null) => value === null ? null : exact(value)

export function reportPeriod(month: string): Range {
  if (!/^(?:19|20|21)\d{2}-(?:0[1-9]|1[0-2])$/.test(month)) throw Error('Invalid month')
  const [y,m] = month.split('-').map(Number)
  // Erbil keeps UTC+03:00 year round. Both endpoints are half-open in UTC.
  const start = (index: number) => new Date(Date.UTC(y,index,1,-3)).toISOString()
  return { from: start(m-1), until: start(m), month }
}

// PostgREST limits a response to the project's row cap. A single .limit(5000)
// may silently return just 1000. Read ordered pages and fail closed on gaps.
async function readRows(db: any, table: string, fields: string, sort: string, period?: Range, tie = 'id', refine?: (q:any)=>any) {
  const batch = 500
  const results: Row[] = []
  const seen = new Set<string>()
  let expected: number | undefined
  while (results.length < 50000) {
    const start = results.length
    let query = db.from(table).select(fields, { count: 'exact' }).order(sort,{ascending:false})
    if (tie !== sort) query = query.order(tie, {ascending:true})
    if (refine) query = refine(query)
    if (period) {
      // Legacy shipment and ledger created_at fields store UTC without tz.
      const stamp = (s: string) => sort === 'received_on' ? new Date(Date.parse(s)+3*3600000).toISOString().slice(0,10)
        : sort === 'occurred_at' || sort === 'opened_at' ? s : s.slice(0,19)
      query = query.gte(sort, stamp(period.from)).lt(sort, stamp(period.until))
    }
    const {data,error,count} = await query.range(start, start + batch - 1)
    if (error || !Array.isArray(data) || !Number.isSafeInteger(count) || count < 0 || count > 50000 ||
        (expected !== undefined && count !== expected)) throw Error('Source unavailable')
    expected = count
    for (const row of data) {
      const key = String(row[tie])
      if (row[tie] == null || !key.trim() || seen.has(key)) throw Error('Source changed during read')
      seen.add(key)
      results.push(row)
    }
    if (results.length === count) return results
    if (!data.length || results.length > count) throw Error('Incomplete source')
  }
  throw Error('Too many rows')
}

const byCurrency = (rows: Row[], value: (row: Row) => number) => {
  const result: Record<string,number> = Object.create(null)
  for (const row of rows) {
    const code = currency(row)
    result[code] = exact((result[code] || 0) + value(row))
  }
  return result
}
const openAmount = (row: Row) => Math.max(0, exact(num(row.total_amount) - num(row.paid_amount)))
export function summarize(shipments: Row[], transactions: Row[], customers: Row[], costs: Row[], fxRows: Row[], costsReady: boolean) {
  const rates = new Map<string,number>([['USD',1]])
  for (const row of fxRows) {
    if (row.is_active !== true) continue
    const base = String(row.base_currency || 'USD').toUpperCase()
    const quote = String(row.quote_currency || 'IQD').toUpperCase()
    const rate = num(row.rate || (base === 'USD' && quote === 'IQD' ? row.usd_to_iqd : 0))
    if (!(rate > 0)) continue
    if (base === 'USD' && !rates.has(quote)) rates.set(quote, rate)
    else if (quote === 'USD' && !rates.has(base)) rates.set(base, 1 / rate)
  }
  const missing = new Set<string>()
  const usd = (row: Row, value: number) => {
    if (!value) return 0
    const code = currency(row), rate = rates.get(code)
    if (rate) return value / rate
    missing.add(code)
    return null
  }
  const total = (rows: Row[], value: (row: Row) => number) => rows.reduce<number|null>((sum,row) => add(sum,usd(row,value(row))),0)
  const tx = transactions.filter(x => !isConfirmedFinanceFixture(x))
  const byType = (...types: string[]) => exact(tx.filter(x => types.includes(String(x.type).toLowerCase())).reduce((n,x) => n + num(x.amount_usd),0))
  const revenue = total(shipments,x => num(x.total_amount))
  const collected = total(shipments,x => num(x.paid_amount))
  const outstanding = total(shipments,openAmount)
  const operating = costsReady ? total(costs,x => num(x.amount)) : null
  const otherIncome = byType('income'), manual = byType('expense','cost','out')
  const expenses = add(operating,manual)
  const profit = revenue === null || expenses === null ? null : exact(revenue + otherIncome - expenses)
  const balances = new Map<string,Row>()
  function account(code: unknown, customer?: Row) {
    const gc = String(code || '').trim().toUpperCase()
    if (!gc) return null
    if (!balances.has(gc)) balances.set(gc, {
      gc_code: gc, name: customer?.name || '—', phone: customer?.phone || '', is_active: customer?.is_active !== false,
      shipment_count: 0, shipment_total: 0, shipment_paid: 0, shipment_outstanding: 0, ledger_delta: 0,
    })
    return balances.get(gc)!
  }
  for (const c of customers) account(c.gc_code || c.code, c)
  const routes = new Map<string,Row>(), modes = new Map<string,Row>()
  const metrics = {shipment_count: shipments.length, weight_kg: 0, volume_cbm: 0, cartons: 0}
  for (const row of shipments) {
    const billed = usd(row,num(row.total_amount)), paid = usd(row,num(row.paid_amount))
    const r = account(row.customer_gc_code)
    if (r) {
      r.shipment_count++
      r.shipment_total = add(r.shipment_total,billed)
      r.shipment_paid = add(r.shipment_paid,paid)
      r.shipment_outstanding = add(r.shipment_outstanding,usd(row,openAmount(row)))
    }
    const route = `${row.origin_key || '—'} → ${row.dest_key || '—'}`
    const mode = String(row.transport_mode || 'other')
    const init = () => ({shipments:0,weight_kg:0,volume_cbm:0,cartons:0,revenue_usd:0})
    if (!routes.has(route)) routes.set(route,{route,...init()})
    if (!modes.has(mode)) modes.set(mode,{mode,...init()})
    const weight = num(row.weight_kg), volume = num(row.volume_cbm), cartons = num(row.carton_count)
    metrics.weight_kg += weight
    metrics.volume_cbm += volume
    metrics.cartons += cartons
    for (const group of [routes.get(route)!,modes.get(mode)!]) {
      group.shipments++
      group.weight_kg += weight
      group.volume_cbm += volume
      group.cartons += cartons
      group.revenue_usd = add(group.revenue_usd, billed)
    }
  }
  for (const x of tx) {
    const r = account(x.gc_code)
    if (!r) continue
    const type = String(x.type).toLowerCase()
    if (type === 'customer_charge' || type === 'adjustment') r.ledger_delta += num(x.amount_usd)
    else if (type === 'customer_payment' || type === 'refund') r.ledger_delta -= num(x.amount_usd)
  }
  const accounts = Array.from(balances.values(),r => {
    const net = rounded(add(r.shipment_outstanding,r.ledger_delta))
    return { ...r, account_balance: net === null ? null : Math.max(0,net), credit_usd: net === null ? null : Math.max(0,-net),
      shipment_total: rounded(r.shipment_total), shipment_paid: rounded(r.shipment_paid),
      shipment_outstanding: rounded(r.shipment_outstanding), ledger_delta: exact(r.ledger_delta) }
  }).sort((a,b) => (b.account_balance ?? -1) - (a.account_balance ?? -1))
  const roundGroups = (groups: Map<string,Row>) => Array.from(groups.values(),r => ({...r, revenue_usd:rounded(r.revenue_usd)}))
  return {
    customers: accounts, exchange_rate_usd_iqd: rates.get('IQD') || null, conversion_rates: Object.fromEntries(rates),
    missing_rates: [...missing].sort(), costs_available: costsReady, routes:roundGroups(routes), modes:roundGroups(modes),
    summary: {
      ...metrics, revenue_usd:rounded(revenue), collected_usd:rounded(collected), outstanding_usd:rounded(outstanding),
      other_income_usd:otherIncome, manual_expense_usd:manual, operating_cost_usd:rounded(operating),
      customer_payments_usd:byType('customer_payment'), customer_charges_usd:byType('customer_charge'), refunds_usd:byType('refund'),
      expense_usd:rounded(expenses), profit_usd:profit, transaction_count:tx.length,
      revenue_by_currency:byCurrency(shipments,x => num(x.total_amount)),
      collected_by_currency:byCurrency(shipments,x => num(x.paid_amount)),
      outstanding_by_currency:byCurrency(shipments,openAmount), costs_by_currency:byCurrency(costs,x => num(x.amount)),
    }
  }
}

async function cashLedger(db: any, reader: any) {
  // Keep the caller's RLS on every branch, loan and transfer query.
  const [balances,entries,legacy,loans,transfers] = await Promise.all([
    reader.from('finance_branch_cash_balances').select('branch,currency,balance,entry_count,last_entry_date').order('branch').order('currency'),
    reader.from('ledger_cash_entries').select('id,branch,currency,direction,amount,kind,entry_date,fx_rate_to_usd,note,source_ref,created_at').order('created_at',{ascending:false}).limit(250),
    db.from('ledger_cash_entries').select('id',{count:'exact',head:true}).is('branch',null),
    readRows(reader,'ledger_loans','id,side,party,reference,amount_iqd,amount_usd,amount_aed,entry_date,status,note,source_ref,created_at','created_at'),
    readRows(reader,'ledger_transfers','id,party,kind,amount_iqd,amount_usd,amount_aed,entry_date,status,note,source_ref,from_branch,to_branch,created_at','created_at'),
  ])
  if (balances.error || entries.error || legacy.error) throw Error('Cash unavailable')
  return {cash_balances:balances.data || [],cash_entries:entries.data || [],cash_legacy_unassigned_count:legacy.count || 0,loans,transfers}
}

// The current balance is account-wide. A payment made this month can
// cover an earlier load, so never subtract receipts from this month's fees.
async function monthlyLoads(db: any, period: Range) {
  const [loads, receipts] = await Promise.all([
    readRows(db,'cargo_loads','id,origin,mode,opened_at','opened_at',period),
    readRows(db,'cargo_payments','id,received_on,amount_usd','received_on',period,'id',q=>q.is('voided_at',null)),
  ])
  const numberOfCents = (value: unknown) => {
    if (value == null || String(value).trim()==='') throw Error('Missing amount')
    const cents = Math.round(num(value)*100)
    if (!Number.isSafeInteger(cents) || cents < 0) throw Error('Invalid amount')
    return cents
  }
  const totals = new Map<string,Row>()
  for (let start=0;start<loads.length;start+=80) {
    const ids = loads.slice(start,start+80).map(row=>row.id)
    const items = await readRows(db,'gc_erbil_load_totals','load_id,amount_usd,weight_kg,cbm,physical_boxes,boxes',
      'load_id',undefined,'load_id',q=>q.in('load_id',ids))
    for (const row of items) totals.set(row.load_id,row)
  }
  const routes = new Map<string,Row>(), modes = new Map<string,Row>()
  const groups = (map: Map<string,Row>, label: string) => {
    if (!map.has(label)) map.set(label,{shipments:0,weight_kg:0,volume_cbm:0,cartons:0,cents:0})
    return map.get(label)!
  }
  let billed = 0
  for (const load of loads) {
    // A load with no goods is absent from the totals view.
    const t = totals.get(load.id)
    const cents = t ? numberOfCents(t.amount_usd) : 0
    billed += cents
    for (const group of [groups(routes,(load.origin || 'dubai')+' → hawler'),groups(modes,load.mode || 'land')]) {
      group.shipments++
      group.weight_kg += num(t?.weight_kg)
      group.volume_cbm += num(t?.cbm)
      group.cartons += num(t?.physical_boxes ?? t?.boxes)
      group.cents += cents
    }
  }
  const paid = receipts.reduce((sum,p)=>sum+numberOfCents(p.amount_usd),0)
  if (!Number.isSafeInteger(billed) || !Number.isSafeInteger(paid)) throw Error('Report overflow')
  const list = (map:Map<string,Row>,key:string) => Array.from(map,([label,g])=>({
    [key]:label, shipments:g.shipments, weight_kg:exact(g.weight_kg), volume_cbm:Math.round(g.volume_cbm*1000)/1000,
    cartons:g.cartons, revenue_usd:g.cents/100,
  }))
  return {loads:loads.length,receipts:receipts.length,billed_usd:billed/100,paid_usd:paid/100,
    routes:list(routes,'route'),modes:list(modes,'mode')}
}

async function loadBalances(db: any) {
  const fields = 'customer_key,directory_customer_id,gc_code,customer_label,lines,unpriced_lines,billed_usd,paid_usd,due_usd,oldest_unpaid_at'
  const balances = await readRows(db,'cargo_customer_balances',fields,'customer_key',undefined,'customer_key')
  return balances.concat(await receiptCredits(db,balances))
}

async function loadCount(db: any) {
  const {count,error}=await db.from('cargo_loads').select('id',{count:'exact',head:true})
  if (error || !Number.isSafeInteger(count) || count<0) throw Error('Load count unavailable')
  return count
}

async function snapshot(db: any, reader: any, range?: Range) {
  const [tx,shipments,customers,current,legacy,fx,cash,cargo,activity] = await Promise.all([
    readRows(db,'finance_transactions','id,type,gc_code,amount_usd,reference,note,created_at','created_at',range),
    readRows(db,'shipments','id,customer_gc_code,total_amount,paid_amount,currency,created_at,archived_at,origin_key,dest_key,transport_mode,weight_kg,volume_cbm,carton_count','created_at',range),
    range ? [] : readRows(db,'customer_directory','id,code,gc_code,name,phone,is_active','created_at'),
    readRows(db,'company_cost_entries','id,category,description,amount,currency,branch,route_key,occurred_at,created_at','occurred_at',range).catch(() => null),
    readRows(db,'company_costs','id,description,amount_iqd,origin_key,dest_key,branch,occurred_at,created_at','occurred_at',range).catch(() => null),
    db.from('exchange_rates').select('rate,usd_to_iqd,is_active,base_currency,quote_currency,created_at').eq('is_active',true).order('created_at',{ascending:false}).limit(100),
    range ? {} : cashLedger(db,reader).catch(() => ({cash_unavailable:true})),
    range ? [] : loadBalances(db).catch(() => null),
    range ? monthlyLoads(db,range) : loadCount(db).catch(() => null),
  ])
  const costs: Row[] = [
    ...(current || []).map((x: Row) => ({...x,source:'company_cost_entries'})),
    ...(legacy || []).map((x: Row) => ({
      id:x.id,category:'legacy_operating_cost',description:x.description,amount:num(x.amount_iqd),currency:'IQD',branch:x.branch,
      route_key:x.origin_key && x.dest_key ? `${x.origin_key} → ${x.dest_key}` : null,occurred_at:x.occurred_at,created_at:x.created_at,source:'company_costs'
    })),
  ].sort((a: Row,b: Row) => String(b.occurred_at).localeCompare(String(a.occurred_at)))
  const {customers:accounts,...report} = summarize(shipments.filter(x => !x.archived_at),tx,customers,costs,
    fx.error ? [] : (fx.data || []),current !== null && legacy !== null)
  if (range) return {kind:'monthly_report',period:range,load_activity:activity,...report}
  return {kind:'finance',period:'all_available_records',...report,customers:accounts,transactions:tx,company_costs:costs,
    cargo_accounts:cargo,load_count:activity,...cash}
}

// Public workflow metadata only. Never forward user or service credentials,
// repository logs, failure text, URLs, or caller-provided paths to this API.
const actionsRoot = 'https://api.github.com/repos/AliBlbas/Globall-Cloud/actions/'
async function actionsMetadata(path: string, signal: AbortSignal): Promise<Row> {
  const r = await fetch(actionsRoot+path, {
    method:'GET',redirect:'error',signal,
    headers:{'Accept':'application/vnd.github+json','User-Agent':'Globall-Cloud-Backup-Status'},
  })
  if (!r.ok) throw Error('Backup status unavailable')
  return await r.json()
}

// Map only known workflow steps. Never expose arbitrary job text or diagnostics.
const backupSteps = new Map([
  ['Dump the database','dump'], ['Encrypt and upload the database backup','encrypt'],
  ['Back up every Storage file','copyFiles'], ['Read the backup back and check it','verify'],
  ['Start a throwaway Supabase on this runner','prepare'],
  ['Download and decrypt the new backup','decrypt'],
  ['Restore the database into the throwaway copy','restoreDb'],
  ['Compare the restored copy with the backup','compare'],
  ['Restore every file into the throwaway copy','restoreFiles'],
  ['Add this run to the backup history in R2','history'],
])

let recentStatus: { expires: number; data: Row } | undefined
// Use job times, not a workflow's original creation time after a rerun.
// An older verified copy is evidence of a restore, never a successful latest run.
function restoredCopy(run:Row,jobs:Row[]) {
  if (run.status!=='completed' || run.conclusion!=='success') return null
  const stages=['Back up the database and every file','Restore drill on a throwaway database','Record the result and alert on failure']
    .map(name=>jobs.find(job=>job?.name===name))
  if (!stages.every(job=>job?.status==='completed' && job.conclusion==='success'
    && job.run_id===run.id && Number.isSafeInteger(job.run_attempt) && job.run_attempt>=1
    && job.run_attempt===run.run_attempt)) return null
  const [copy,restore]=stages
  const at=Date.parse(copy!.started_at),start=Date.parse(restore!.started_at),end=Date.parse(restore!.completed_at)
  if (!(at>=Date.parse(run.created_at) && start>=at && end>=start && end<=Date.now()+300000)) return null
  return {run_id:run.id, attempt:run.run_attempt, backed_up_at:new Date(at).toISOString(),
    verified_at:new Date(end).toISOString(), age_seconds:Math.max(0,Math.floor((Date.now()-at)/1000)),
    restore_seconds:Math.ceil((end-start)/1000)}
}

export async function backupStatus() {
  // Only a super admin can request this. Cache only the reduced public result.
  if (recentStatus && Date.now() < recentStatus.expires) return recentStatus.data
  const signal = AbortSignal.timeout(6500)
  const [workflow,history] = await Promise.all([
    actionsMetadata('workflows/backup.yml',signal),
    actionsMetadata('workflows/backup.yml/runs?branch=Product&per_page=20',signal),
  ])
  if (workflow.path !== '.github/workflows/backup.yml' || typeof workflow.state !== 'string' ||
      !Array.isArray(history.workflow_runs)) throw Error('Backup status unavailable')
  // Ignore unrelated event types. Never skip a newer malformed response
  // and present an older success as if it were the latest result.
  const runs: Row[] = history.workflow_runs.filter((row: Row) =>
    row?.path === workflow.path && row.head_branch === 'Product' && ['schedule','workflow_dispatch'].includes(row.event))
  if ((!runs.length && history.workflow_runs.length) || runs.some(r =>
    !Number.isSafeInteger(r.id) || r.id < 1 || typeof r.created_at !== 'string' ||
    !Number.isFinite(Date.parse(r.created_at)) || Date.parse(r.created_at)>Date.now()+300000 ||
    !['completed','in_progress','queued','requested','waiting','pending'].includes(r.status))) {
    throw Error('Backup status unavailable')
  }
  const attemptTime = (run:Row) => {
    const first = Date.parse(run.created_at), retry = Date.parse(run.run_started_at)
    return run.run_attempt>1 && retry>=first && retry<=Date.now()+300000 ? retry : first
  }
  runs.sort((a,b) => attemptTime(b)-attemptTime(a) || b.id-a.id)
  const latest = runs[0]
  const data: Row = {
    kind:'backup_status', enabled:workflow.state === 'active', checked_at:new Date(Date.now()).toISOString(),
    state:'never', started_at:null, run_id:null, backup:'unknown', restore:'unknown', report:'unknown', setup_failed:false
  }
  if (latest) {
    data.started_at = new Date(attemptTime(latest)).toISOString()
    data.run_id = latest.id
    data.state = latest.status !== 'completed' ? 'running' : latest.conclusion === 'success' ? 'unverified' : 'failed'
    const complete = latest.status === 'completed'
    // A queued run can still have jobs from a prior attempt. Only request
    // stages once work starts, and use the latest attempt returned by GitHub.
    let jobs: Row[] = []
    if (complete || latest.status === 'in_progress') {
      try {
        const details = await actionsMetadata(`runs/${latest.id}/jobs`,signal)
        if (!Array.isArray(details.jobs)) throw Error('Backup status unavailable')
        jobs = details.jobs
      } catch (error) {
        // A transient metadata error can never turn into a verified result.
        // While running, the run itself is known, even if steps are pending.
        if (complete) throw error
      }
    }
    const backup = jobs.find(job => job?.name === 'Back up the database and every file')
    const restore = jobs.find(job => job?.name === 'Restore drill on a throwaway database')
    const report = jobs.find(job => job?.name === 'Record the result and alert on failure')
    const result = (job?: Row) => {
      if (!job || (job.status && job.status !== 'completed')) {
        if (complete) return 'unknown'
        return job?.status === 'in_progress' ? 'running' : 'pending'
      }
      return ['success','failure','skipped','cancelled'].includes(job.conclusion) ? job.conclusion : 'unknown'
    }
    data.backup = result(backup)
    data.restore = result(restore)
    data.report = result(report)
    data.setup_failed = data.backup === 'failure' && Array.isArray(backup?.steps) &&
      backup.steps.some((step: Row)=>step?.name === 'Check the backup settings' && step?.conclusion === 'failure')
    const selected = [backup,restore,report].find(job => result(job) === (complete ? 'failure' : 'running'))
    if (Array.isArray(selected?.steps)) {
      const step = selected.steps.find((row: Row) => complete ? row?.conclusion === 'failure' : row?.status === 'in_progress')
      const name = backupSteps.get(step?.name)
      if (name && (!complete || data.state === 'failed')) data.stage = name
    }
    if (complete && latest.conclusion === 'success' && data.backup === 'success' &&
        data.restore === 'success' && data.report === 'success') {
      // Only advance the freshness clock after a complete rerun. A partial
      // rerun can still be reporting the previous copy.
      const proof=restoredCopy(latest,jobs)
      if (proof) data.restored_copy=proof
      data.state = Date.now() - Date.parse(proof?.backed_up_at || latest.created_at) > 36*3600000 ? 'stale' : 'verified'
    }
    if (!data.restored_copy && !['verified','stale'].includes(data.state)) {
      const previous = runs.slice(1).find(run=>run.status==='completed' && run.conclusion==='success' && run.id!==latest.id && Number.isSafeInteger(run.run_attempt) && run.run_attempt>0)
      if (previous) {
        try {
          const old=await actionsMetadata(`runs/${previous.id}/jobs`,signal)
          const proof=Array.isArray(old.jobs) ? restoredCopy(previous,old.jobs) : null
          if (proof) data.restored_copy=proof
        } catch { /* Keep the latest status even when the earlier proof is unavailable. */ }
      }
    }
  }
  recentStatus = {expires:Date.now()+60000,data}
  return data
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null,{headers:headers(req)})
  if (req.method !== 'GET') return json(req,{error:'Method not allowed'},405)
  try {
    const {db,reader,role} = await auth(req)
    const params = new URL(req.url).searchParams
    if (params.has('backup_status')) {
      if (role !== 'super_admin') return json(req,{error:'Permission required'},403)
      if (params.get('backup_status') !== '1' || [...params].length !== 1) return json(req,{error:'Invalid request'},400)
      try { return json(req,await backupStatus()) }
      catch { return json(req,{error:'Backup status unavailable'},503) }
    }
    const month = params.get('month')
    const period = month === null ? undefined : reportPeriod(month)
    return json(req,await snapshot(db,reader,period))
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (message === 'Unauthorized') return json(req,{error:message},401)
    if (message === 'Finance permission required') return json(req,{error:message},403)
    if (message === 'Invalid month') return json(req,{error:message},400)
    return json(req,{error:'Finance report unavailable'},503)
  }
})
