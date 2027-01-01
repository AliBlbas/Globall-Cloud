/*
 * Behavioural tests for Staff Console browser code that has no other test:
 * - the Analytics tab asks the server once per open and never paints over another tab;
 * - modal save buttons run once until their request finishes (no double create);
 * - no script declares the same function twice in one scope (the later one silently wins);
 * - the QR / Barcode button in a customer's details opens that customer's code.
 * Plain Node with small DOM stand-ins, so no browser is needed. Run through `npm test`.
 */
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8')
let passed = 0
const failures = []
const check = (name, ok, extra = '') => { if (ok) passed += 1; else failures.push(extra ? `${name} — ${extra}` : name) }
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
const within = (promise, ms = 1000) => Promise.race([promise, new Promise((resolve) => setTimeout(resolve, ms))])

// ---- Analytics tab (gc-staff-traffic-intelligence.js)
{
  const view = { innerHTML: '' }
  let activeTab = 'analytics'
  const calls = []
  let reply = () => Promise.resolve({ summary: { total_shipments: 4, active_shipments: 1 }, routes: [], staff: [], recent_costs: [] })
  const document = {
    getElementById: (id) => (id === 'view' ? view : null),
    querySelector: (sel) => (sel === '.nav-btn.active[data-tab]' ? { dataset: { tab: activeTab } } : null),
  }
  const window = {
    gcSupabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'token' } } }) } },
  }
  const fetch = async (url) => {
    calls.push(String(url))
    // A request loop is stopped here so the test fails instead of running forever.
    if (calls.length > 25) return new Promise(() => {})
    const body = await reply()
    return { ok: true, status: 200, json: async () => body }
  }
  const context = vm.createContext({ window, document, fetch, console, setTimeout, clearTimeout })
  vm.runInContext(read('gc-staff-traffic-intelligence.js'), context, { filename: 'gc-staff-traffic-intelligence.js' })
  const render = window.gcStaffTrafficRender
  check('analytics add-on exposes its renderer', typeof render === 'function')

  await within(render(), 300)
  for (let i = 0; i < 5; i += 1) await tick()
  check('opening Analytics asks the server once (no request loop)', calls.length === 1, `requests: ${calls.length}`)
  if (calls.length !== 1) {
    // The later cases assume one request per open; report now rather than wait on a loop.
    for (const f of failures) console.log('FAIL', f)
    console.log(`${failures.length} Staff Console behaviour check(s) failed (${passed} passed)`)
    process.exit(1)
  }
  check('opening Analytics paints the dashboard', view.innerHTML.includes('gc-intel-shell'), view.innerHTML.slice(0, 80))

  // A slow reply that arrives after staff moved to another tab must not replace that tab.
  let release
  reply = () => new Promise((resolve) => { release = () => resolve({ summary: {} }) })
  const slow = render(true)
  await tick()
  activeTab = 'alerts'
  view.innerHTML = 'ALERTS TAB'
  release()
  await within(slow)
  check('a late Analytics reply does not paint over another tab', view.innerHTML === 'ALERTS TAB', view.innerHTML.slice(0, 80))

  // Two opens in a row: only the newer reply paints.
  activeTab = 'analytics'
  const releases = []
  reply = () => new Promise((resolve) => { releases.push(resolve) })
  const first = render(true)
  await tick()
  const second = render(true)
  await tick()
  releases[1]?.({ summary: { total_shipments: 2 }, routes: [{ route: 'NEWER', shipments: 2 }] })
  await within(second)
  releases[0]?.({ summary: { total_shipments: 1 }, routes: [{ route: 'OLDER', shipments: 1 }] })
  await within(first)
  check('only the newest Analytics reply paints', view.innerHTML.includes('NEWER') && !view.innerHTML.includes('OLDER'))

  // A failed reply shows the error and its retry once, only while the tab is open.
  reply = () => Promise.reject(new Error('offline'))
  const before = calls.length
  await within(render(true))
  check('an Analytics error is shown with a retry, after one request', view.innerHTML.includes('Analytics service error') && calls.length === before + 1)
}

// ---- Modal save buttons (staff-os-v5-20261017.js guardModalActions)
{
  const source = read('staff-os-v5-20261017.js')
  check('openModal wraps the modal buttons once their handlers are set', /queueMicrotask\(\(\)=>guardModalActions\(back\)\)/.test(source))
  const fn = source.match(/function guardModalActions\(root\)\{.*\}\)\}/)
  check('guardModalActions is declared on one line the test can load', Boolean(fn))
  if (fn) {
    const guard = vm.runInNewContext(`(${fn[0]})`)
    const makeButton = () => {
      const attrs = {}
      return { dataset: {}, disabled: false, onclick: null, setAttribute: (k, v) => { attrs[k] = v }, removeAttribute: (k) => { delete attrs[k] }, attrs }
    }
    const save = makeButton()
    let creates = 0
    let finish
    save.onclick = async () => { creates += 1; await new Promise((resolve) => { finish = resolve }) }
    const close = makeButton() // a button without a handler is left alone
    const root = { querySelectorAll: () => [save, close] }
    guard(root)
    guard(root) // wrapping twice must not stack guards
    const firstClick = save.onclick({})
    const secondClick = save.onclick({})
    await tick()
    check('a double click on Save sends one request', creates === 1, `requests: ${creates}`)
    check('Save is disabled and marked busy while its request runs', save.disabled === true && save.attrs['aria-busy'] === 'true')
    finish()
    await firstClick; await secondClick
    check('Save is enabled again when the request finishes', save.disabled === false && !('aria-busy' in save.attrs) && save.dataset.busy === undefined)
    save.onclick({})
    await tick()
    check('Save works again after the first request finished', creates === 2, `requests: ${creates}`)
    finish()
    // Handlers that stop when their own button is already disabled (the receipt form) must still run.
    const receipt = makeButton()
    let receiptSent = 0, receiptDone = () => {}
    receipt.onclick = async () => { if (receipt.disabled) return; receipt.disabled = true; receiptSent += 1; await new Promise((resolve) => { receiptDone = resolve }) }
    guard({ querySelectorAll: () => [receipt] })
    const receiptClick = receipt.onclick({})
    receipt.onclick({})
    await tick()
    check('a handler that checks its own disabled button still sends its request, once', receiptSent === 1, `requests: ${receiptSent}`)
    check('that button is disabled and busy while the request runs', receipt.disabled === true && receipt.attrs['aria-busy'] === 'true')
    receiptDone(); await receiptClick
    check('that button is enabled again afterwards', receipt.disabled === false && receipt.dataset.busy === undefined)
    const syncThrow = makeButton()
    syncThrow.onclick = () => { throw new Error('bad input') }
    guard({ querySelectorAll: () => [syncThrow] })
    let syncRejected = false
    await syncThrow.onclick({}).catch(() => { syncRejected = true })
    check('a handler that throws at once leaves the button usable', syncRejected && syncThrow.disabled === false && syncThrow.dataset.busy === undefined)
    const failing = makeButton()
    failing.onclick = async () => { throw new Error('server said no') }
    guard({ querySelectorAll: () => [failing] })
    let rejected = false
    try { await failing.onclick({}) } catch { rejected = true }
    check('a failed save re-enables the button', rejected && failing.disabled === false)
    check('a button with no handler is not given one', close.onclick === null)
  }
}

// ---- One name, one function: a second declaration in the same scope silently replaces the first.
{
  const files = [
    ...fs.readdirSync(ROOT).filter((f) => f.endsWith('.js')),
    ...fs.readdirSync(path.join(ROOT, 'app')).filter((f) => f.endsWith('.js')).map((f) => `app/${f}`),
    ...fs.readdirSync(path.join(ROOT, 'supabase/functions')).map((d) => `supabase/functions/${d}/index.ts`).filter((f) => fs.existsSync(path.join(ROOT, f))),
  ]
  const duplicates = []
  for (const rel of files) {
    const kind = rel.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS
    const src = ts.createSourceFile(rel, read(rel), ts.ScriptTarget.Latest, true, kind)
    const visit = (node) => {
      if (node.statements) {
        const seen = new Map()
        for (const s of node.statements) {
          if (!ts.isFunctionDeclaration(s) || !s.name || !s.body) continue // bodiless TS overloads are fine
          const line = src.getLineAndCharacterOfPosition(s.getStart()).line + 1
          if (seen.has(s.name.text)) duplicates.push(`${rel}: ${s.name.text} at lines ${seen.get(s.name.text)} and ${line}`)
          else seen.set(s.name.text, line)
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(src)
  }
  check(`no function is declared twice in one scope (${files.length} files)`, duplicates.length === 0, duplicates.join('; '))
}

// Exercise the real Staff overview renderer with unavailable and available feeds.
{
  const source = read('staff-os-v5-20261017.js')
  const renderer = source.slice(source.indexOf('  function loadOverview()'), source.indexOf('  async function renderShipments('))
    .replace(/  function updateOverviewSections\([\s\S]+?(?=  function renderOverview)/,
      'function updateOverviewSections(view, sections, html) { view.innerHTML = html }\n')
  const retry = { onclick: null }
  const view = {
    innerHTML: '', isConnected: true, replaceChildren() { this.innerHTML = '' },
    querySelectorAll: () => [],
    querySelector: selector => selector === '[data-overview-retry]' && view.innerHTML.includes('data-overview-retry') ? retry : null
  }
  const retries = []
  let unavailable = true
  let finance = true
  let financeCalls = 0
  let audit = true
  let auditCalls = 0
  let summary = {billed_usd:20,paid_usd:2,due_usd:18,credit_usd:0,debtors:1,unpriced_lines:1}
  const reads = []
  let notices = []
  let holdLog = null
  let customers = {items: [{is_active:true,auth_user_id:null}]}
  let withGoods = []
  const accountCalls = []
  const listeners = new Set()
  const request = async (...asked) => { accountCalls.push(asked); if (withGoods instanceof Error) throw withGoods; return {ok: true, customers: withGoods} }
  const api = async kind => {
    reads.push(kind)
    if (kind === '?view=account_summary' || kind === 'finance') financeCalls++
    if (kind === 'log') auditCalls++
    if (kind === 'log' && holdLog) await holdLog
    if (unavailable) throw Error('Load failed <network>')
    if (kind === '?view=account_summary') return {summary}
    if (kind === '?view=loads') return {loads:[{origin:'china',mode:'sea',status:'shipped'}]}
    if (kind === 'alerts') return {items: notices}
    if (kind === 'customers') return customers
    return kind === 'shipments' ? { items: [{status: 'in_transit'}] } : { items: [] }
  }
  const context = {
    activeTabLoadId: 1, state: { tab: 'overview', staff: { id: 'fixture', role: 'operations' }, data: {} },
    canViewFinance: () => finance, canViewAudit: () => audit, ops: api, account: api, request, FN: {account: 'account-admin'},
    document: { getElementById: () => view },
    staffAlertPage:()=>api('alerts'), updateBadges() {}, requestAnimationFrame: callback => setImmediate(callback),
    loadTab: (...args) => retries.push(args), number: String, money: n => '$' + n,
    errorText: err => err.message, esc: v => String(v).replaceAll('<', '&lt;'),
    window: {
      gcCargoKit: {api},
      addEventListener: (type, listener) => { if (type === 'gc:accounts-changed') listeners.add(listener) },
      removeEventListener: (type, listener) => { if (type === 'gc:accounts-changed') listeners.delete(listener) },
    }, routeLabel: String,
    date: () => '16.12.2026', MODES: ['air','land','sea'], modeLabel: String,
  }
  const render = vm.runInNewContext(`${renderer}\nloadOverview`, context)
  const flush = () => new Promise(resolve=>setImmediate(()=>setImmediate(resolve)))
  render()
  check('overview paints immediately without presenting pending data as errors', view.innerHTML.includes('کۆی بارەکان</span><strong>—</strong>') && !view.innerHTML.includes('gc-dashboard-health'))
  await flush()
  check('missing feeds show diagnostics with escaped details and no invented shipment or health numbers',
    view.innerHTML.includes('gc-dashboard-health') && view.innerHTML.includes('&lt;network>') &&
    view.innerHTML.includes('کۆی بارەکان</span><strong>—</strong>') && !view.innerHTML.includes('60%</strong>'))
  check('overview retry reloads only the dashboard', typeof retry.onclick === 'function')
  retry.onclick?.()
  check('the retry action refreshes overview', retries[0]?.[0] === 'overview' && retries[0]?.[1] === true)
  unavailable = false
  finance = false
  financeCalls = 0
  let releaseLog
  holdLog = new Promise(resolve=>{ releaseLog=resolve })
  render()
  await flush()
  check('shipments render before a delayed audit feed', view.innerHTML.includes('کۆی بارەکان</span><strong>1</strong>') && view.innerHTML.includes('لە بارکردندایە…'))
  releaseLog()
  await flush()
  holdLog = null
  check('the priority card is ahead of metrics and administrative panels',
    view.innerHTML.indexOf('gc-dashboard-priority') < view.innerHTML.indexOf('tower-kpis') &&
    view.innerHTML.indexOf('tower-kpis') < view.innerHTML.indexOf('gc-customer-bridge-panel'))
  check('healthy overview shows real counts without calling finance for a non-finance role',
    !view.innerHTML.includes('gc-dashboard-health') && view.innerHTML.includes('کۆی بارەکان</span><strong>1</strong>') &&
    financeCalls === 0 && !view.innerHTML.includes('data-load-balances'))
  check('a role that may read the audit log sees the recent actions card', auditCalls > 0 && view.innerHTML.includes('دوایین ڕووداوەکان'))
  // account-admin refuses ?kind=log for warehouse roles; asking anyway showed
  // them "some data did not load" on every visit.
  audit = false
  auditCalls = 0
  render()
  await flush()
  check('a role without audit access never asks for the log and sees no failed source',
    auditCalls === 0 && !view.innerHTML.includes('دوایین ڕووداوەکان') && !view.innerHTML.includes('gc-dashboard-health') &&
    view.innerHTML.includes('کۆی بارەکان</span><strong>1</strong>'))
  audit = true
  finance = true
  summary = {billed_usd:55, paid_usd:12, due_usd:46, credit_usd:3, debtors:2, unpriced_lines:2}
  notices = Array.from({length:23},() => ({title:'Unread staff notice',read_by:[]}))
  render()
  await flush()
  check('the load list supplies all four stages and routes, without a second legacy source',
    reads.includes('?view=loads') && !reads.includes('shipments') && !reads.includes('finance') &&
    ['receiving','shipped','arrived','closed'].every(stage=>view.innerHTML.includes('data-flow-status="'+stage+'"')) &&
    view.innerHTML.includes('data-flow-origin="china"') && !view.innerHTML.includes('data-individual'))
  check('dashboard shows the verified customer totals with credit separate from debt',
    view.innerHTML.includes('data-load-balances') && [55,12,46,3].every(n=>view.innerHTML.includes('$'+n+'</bdi>')))
  summary = {...summary, paid_usd:null}
  render()
  await flush()
  check('an unavailable finance summary preserves the shipment count without inventing a payment',
    view.innerHTML.includes('gc-dashboard-health') && !view.innerHTML.includes('$0</bdi>') &&
    view.innerHTML.includes('کۆی بارەکان</span><strong>1</strong>'))
  check('unread notices are distinct from data completeness',
    view.innerHTML.includes('ئاگاداریی نەخوێندراوەی ستاف</span><strong>23</strong>') &&
    view.innerHTML.includes('سەرچاوەی داتا') && !view.innerHTML.includes('100%</strong>'))

  // Most customers never needed an account: only those with goods and no link are work.
  summary = {...summary, paid_usd:12}
  notices = []
  const show = async () => { render(); await flush() }
  const card = name => view.innerHTML.match(new RegExp(`<section class="card[^"]*${name}[\\s\\S]*?</section>`))?.[0] || ''
  const calm = () => card('gc-dashboard-priority').includes('هیچ کاری فۆری نییە') && !card('gc-dashboard-priority').includes('<button type="button" class="gc-followup-action"')
  await show()
  check('a customer without an account alarms nobody', calm() && !view.innerHTML.includes('پەیوەستکردنی هەژماری کڕیار'))
  check('the customer card has no red mark for customers without an account',
    card('gc-customer-bridge-panel').includes('کڕیاری چالاکی بێ هەژمار</span><strong>1</strong>') && !card('gc-customer-bridge-panel').includes('class="pill'))
  check('only Super Admin asks who still needs an account', accountCalls.length === 0 && listeners.size === 0, JSON.stringify(accountCalls))
  customers = {items: [{is_active:true,auth_user_id:'a'}, {is_active:false,auth_user_id:null}]}
  await show()
  check('the customer card says when every active customer has an account', card('gc-customer-bridge-panel').includes('<span class="pill mint">بەستنەوەکان دروستن</span>'))
  customers = {items: [{is_active:true,auth_user_id:null}]}

  context.state.staff = {id: 'fixture', role: 'super_admin'}
  const waiting = (invite = null) => ({id: 'x', goods: [{place:'erbil',cartons:1,pieces:0}], invite})
  const row = () => view.innerHTML.match(/<button type="button" class="gc-followup-action"[^>]*data-gco-open="accounts"[\s\S]*?<\/button>/)?.[0] || ''
  withGoods = [waiting(), waiting({open:false,expires_at:'2026-01-01T00:00:00Z'}), waiting({open:true,expires_at:'2099-01-01T00:00:00Z'})]
  await show()
  check('Super Admin sees how many customers have goods and no open link, and one tap opens the list',
    row().includes('data-tone="warn"') && !row().includes('data-jump') && row().includes('<b>هەژمار بۆ کڕیاران</b>') &&
    row().includes('<small>2 کڕیار کاڵایان هەیە و بەستەری چالاککردنی کارایان نییە.</small>') && !calm(), row() || card('gc-dashboard-priority').slice(0, 600))
  check('it asks for the customers with goods only, with a GET: opening the page changes nothing',
    JSON.stringify(accountCalls) === JSON.stringify([['account-admin', '/?kind=customer&with_goods=1']]) && !reads.includes('customer'), JSON.stringify(accountCalls))
  // A link was made in the window that is open over the page: read this one source again, nothing else.
  const audits = auditCalls
  withGoods = [waiting()]
  check('the page listens once for new links', listeners.size === 1)
  for (const listener of [...listeners]) listener()
  await flush()
  check('after a new link the number is read again, and only that', row().includes('<small>1 کڕیار کاڵای هەیە و بەستەری چالاککردنی کارای نییە.</small>') && auditCalls === audits, row())
  withGoods = Error('Load failed')
  for (const listener of [...listeners]) listener()
  await flush()
  check('a failed second reading leaves the number that was read', row().includes('<small>1 کڕیار') && !view.innerHTML.includes('gc-dashboard-health'))
  withGoods = []
  for (const listener of [...listeners]) listener()
  await flush()
  check('nobody left: no line', calm())
  context.state.tab = 'customers'
  accountCalls.length = 0
  for (const listener of [...listeners]) listener()
  check('after leaving the page nothing listens or asks any more', listeners.size === 0 && accountCalls.length === 0)
  context.state.tab = 'overview'
  // The page can be newer than the server: that one answers with the whole customer directory.
  const newer = context.request
  context.request = async () => ({items: [{id: 'x', auth_user_id: null}, {id: 'y', auth_user_id: null}], kind: 'customer'})
  await show()
  check('an older server gives no wrong number', calm() && !view.innerHTML.includes('gc-dashboard-health'))
  context.request = newer
  withGoods = Error('Load failed')
  await show()
  check('a source that failed is named with the others and makes no number', !row() && view.innerHTML.includes('gc-dashboard-health') && view.innerHTML.includes('<b>هەژمار بۆ کڕیاران</b>'))
  // Until the answer is here the page does not say that there is nothing to do.
  let release = () => {}
  context.request = () => new Promise(resolve => { release = () => resolve({customers: []}) })
  await show()
  check('it waits for this source before it says that nothing is to do', !calm() && card('gc-dashboard-priority').includes('لە بارکردندایە'))
  release(); await flush()
  check('and says so afterwards', calm())
}

// ---- The console offers the audit log to exactly the roles account-admin answers
{
  const list = (source, pattern) => (source.match(pattern)?.[1].match(/'[a-z_]+'/g) || []).sort().join()
  const shown = list(read('staff-os-v5-20261017.js'), /const AUDIT_ROLES = new Set\(\[([^\]]+)\]\)/)
  const allowed = list(read('supabase/functions/account-admin/index.ts'), /const canRead = \[([^\]]+)\]\.includes\(role\)/)
  check('the audit log is offered to exactly the roles the server lets read it', shown !== '' && shown === allowed, `console: ${shown} | server: ${allowed}`)
}

// ---- Customer details: the QR / Barcode button (staff-os-v5-20261017.js)
{
  const lines = read('staff-os-v5-20261017.js').split('\n')
  const from = lines.findIndex(l=>l.startsWith('  async function customerDetail(id) {'))
  const end = lines.findIndex((l,i)=>i>from && l==='  }')
  const detail = from>=0 && end>from ? lines.slice(from,end+1).join('\n') : null
  const qr = lines.find((l) => l.startsWith('  async function customerCode(id) {'))
  check('the customer detail dialog and its QR handler are available', Boolean(detail && qr))
  if (detail && qr) {
    const modals = []
    const elements = {}
    const element = (id) => (elements[id] ||= { id, onclick: null })
    const context = vm.createContext({
      state: { data: { customers: [{ id: 7, gc_code: 'GC-007', name: 'Test Customer', phone: '0750 000 0000', is_active: true }], shipments: [] } },
      canViewFinance: () => false,
      openModal: (title,body,footer) => {
        if (!modals.length) check('customer details render the real QR button and a dedicated shipment panel',
          body.includes('id="customerQRBtn"') && body.includes('data-profile-activity'))
        modals.push(title)
        return { querySelector: selector => ['h2', '[data-customer-edit]', '#customerQRBtn'].includes(selector) ? element(selector) : null }
      },
      isSuperAdmin: () => false,
      closeModal: () => {},
      finPick: (ckb,ar,en)=>en, finDate:String,
      showProfileActivity: (card,customer)=>{ check('the profile is requested for this customer ID',customer.id===7) },
      esc: String, number: String, money: String, date: String, modeLabel: String, statusLabel: String,
      toast: () => {},
      document: { getElementById: element },
      window: {},
      location: { origin: 'https://globallcloud.com' },
    })
    vm.runInContext(`${detail}\n${qr}`, context, { filename: 'staff-os-v5-20261017.js' })
    await context.customerDetail(7)
    let clickError = null
    try { element('#customerQRBtn').onclick() } catch (error) { clickError = error }
    check('the QR / Barcode button in customer details opens that customer\'s code',
      !clickError && modals.at(-1) === 'GC Identity · GC-007', clickError ? clickError.message : `modals: ${modals.join(' | ')}`)
  }
}

if (failures.length) {
  for (const f of failures) console.log('FAIL', f)
  console.log(`${failures.length} Staff Console behaviour check(s) failed (${passed} passed)`)
  process.exit(1)
}
console.log(`Staff Console behaviour: ${passed} checks passed`)
process.exit(0)
