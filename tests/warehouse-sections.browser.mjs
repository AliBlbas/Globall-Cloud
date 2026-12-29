#!/usr/bin/env node
/**
 * Warehouse sections browser contract test.
 *
 * This is deliberately standalone: it loads the checked-in gc-cargo-sections module and the
 * real staff/module stylesheets and weight helpers into an isolated document. The API, gcStaffLoadTab
 * and the legacy handlers are browser-only mocks. It never opens the production page, auth
 * session, Supabase, or a write endpoint.
 *
 * Usage:
 *   PLAYWRIGHT_PACKAGE=/path/to/playwright node tests/warehouse-sections.browser.mjs
 *
 * The suite is written for the warehouse hub API being added by the feature:
 *   gcCargoSections.render('warehouses')
 *   [data-warehouse-place] values: dubai, china, usa, erbil
 *   [data-warehouse-origin] values: dubai, china, usa (Erbil only)
 *   [data-warehouses-back] and [data-erbil-sources-back]
 */
import { createRequire } from 'node:module'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const playwright = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright')
const { chromium, webkit } = playwright

const ROOT = join(fileURLToPath(new URL('..', import.meta.url)))
const LOADS_MODULE = join(ROOT, 'gc-staff-cargo-loads-20261211.js')
const MODULE = join(ROOT, 'gc-cargo-sections-20261213.js')
const STAFF_CSS = join(ROOT, 'staff-os-v5.css')
const MODULE_CSS = join(ROOT, 'gc-cargo-sections-20261213.css')
const OUT = fs.mkdtempSync(join(tmpdir(), 'gc-warehouse-'))
for (const file of [LOADS_MODULE, MODULE, STAFF_CSS, MODULE_CSS]) {
  if (!fs.existsSync(file)) throw new Error(`Missing fixture asset: ${file}`)
}

let failures = 0
const check = (label, passed, detail = '') => {
  if (passed) console.log(`  ✓ ${label}`)
  else {
    failures++
    console.error(`FAIL ${label}${detail ? ` — ${detail}` : ''}`)
  }
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// Deliberately use different, searchable identifiers for every origin. The records that must
// never appear in stock are also named so an accidental fallback is easy to diagnose.
const LOADS = [
  { id: 'load-dubai-receiving', load_code: 'DXB-101', status: 'receiving', origin: 'dubai', mode: 'land', opened_at: '2026-12-10', boxes: 5, lines: 1 },
  { id: 'load-dubai-other', load_code: 'DXB-CANCELLED', status: 'cancelled', origin: 'dubai', mode: 'land', opened_at: '2026-12-09', boxes: 8, lines: 1 },
  { id: 'load-dubai-shipped', load_code: 'DXB-SHIPPED', status: 'shipped', origin: 'dubai', mode: 'land', shipped_at: '2026-12-08', boxes: 4, lines: 1 },
  { id: 'load-china-receiving', load_code: 'CHN-202', status: 'receiving', origin: 'china', mode: 'sea', opened_at: '2026-12-11', boxes: 6, lines: 1, cbm: 1.25 },
  { id: 'load-china-cancelled', load_code: 'CHN-CANCELLED', status: 'cancelled', origin: 'china', mode: 'sea', opened_at: '2026-12-07', boxes: 3, lines: 1 },
  { id: 'load-usa-receiving', load_code: 'USA-303', status: 'receiving', origin: 'usa', mode: 'land', opened_at: '2026-12-12', boxes: 7, lines: 1 },
  { id: 'load-unknown-receiving', load_code: 'UNK-404', status: 'receiving', origin: 'mars', mode: 'land', opened_at: '2026-12-12', boxes: 13, lines: 1 },
  { id: 'load-missing-origin', load_code: 'MISSING-ORIGIN', status: 'receiving', mode: 'land', opened_at: '2026-12-12', boxes: 14, lines: 1 },
  { id: 'load-erbil-dubai-onway', load_code: 'DXB-ONWAY', status: 'shipped', origin: 'dubai', mode: 'land', shipped_at: '2026-12-12', boxes: 9, lines: 1 },
  { id: 'load-erbil-china-onway', load_code: 'CHN-ONWAY', status: 'shipped', origin: 'china', mode: 'sea', shipped_at: '2026-12-13', boxes: 10, lines: 1 },
  { id: 'load-erbil-usa-onway', load_code: 'USA-ONWAY', status: 'shipped', origin: 'usa', mode: 'land', shipped_at: '2026-12-13', boxes: 11, lines: 1 },
  { id: 'load-erbil-cancelled', load_code: 'ERB-CANCELLED', status: 'cancelled', origin: 'dubai', mode: 'land', boxes: 99, lines: 1 },
  { id: 'load-erbil-dubai-arrived', load_code: 'DXB-ARRIVED', status: 'arrived', origin: 'dubai', mode: 'land', arrived_at: '2026-12-14', boxes: 5, lines: 3 },
  { id: 'load-erbil-china-arrived', load_code: 'CHN-ARRIVED', status: 'arrived', origin: 'china', mode: 'sea', arrived_at: '2026-12-14', boxes: 4, lines: 1, cbm: 2.1 },
  { id: 'load-erbil-usa-arrived', load_code: 'USA-ARRIVED', status: 'arrived', origin: 'usa', mode: 'land', arrived_at: '2026-12-14', boxes: 3, lines: 1 },
  { id: 'load-erbil-dubai-closed', load_code: 'DXB-CLOSED', status: 'closed', origin: 'dubai', mode: 'land', arrived_at: '2026-12-13', boxes: 1, lines: 1 },
]

const DETAILS = {
  'load-dubai-receiving': [
    { id: 'item-dubai-stock', gc_code: 'GC-DXB-KEEP', customer_label: 'Dubai stock', item_type: 'FABRIC', boxes: 5, pieces: 10, dubai_weight_kg: 12.5, weight_kg: 20, created_at: '2026-12-10' },
  ],
  'load-china-receiving': [
    { id: 'item-china-stock', gc_code: 'GC-CHN-KEEP', customer_label: 'China stock', item_type: 'ELECTRONICS', boxes: 6, pieces: 12, weight_kg: 18, cbm: 1.25, created_at: '2026-12-11' },
  ],
  'load-usa-receiving': [
    { id: 'item-usa-stock', gc_code: 'GC-USA-KEEP', customer_label: 'USA stock', item_type: 'SHOES', boxes: 7, pieces: 14, weight_kg: 28, created_at: '2026-12-12' },
  ],
  'load-unknown-receiving': [
    { id: 'item-unknown', gc_code: 'GC-UNKNOWN-MUST-NOT-ROUTE', customer_label: 'Unknown origin', item_type: 'OTHER', boxes: 13, pieces: 13, weight_kg: 13, created_at: '2026-12-12' },
  ],
  'load-missing-origin': [
    { id: 'item-missing-origin', gc_code: 'GC-MISSING-ORIGIN-MUST-NOT-ROUTE', customer_label: 'Missing origin', item_type: 'OTHER', boxes: 14, pieces: 14, weight_kg: 14, created_at: '2026-12-12' },
  ],
  'load-erbil-dubai-arrived': [
    // This row must remain visible, and the stock count must use remaining cartons (3 - 1 = 2),
    // not the original boxes value of 99.
    { id: 'item-erbil-dubai-partial', gc_code: 'GC-ERB-DXB-PARTIAL', customer_label: 'Dubai partial', item_type: 'TEXTILES', boxes: 99, pieces: 9, weight_kg: 31, cartons_expected: 5, cartons_in_erbil: 3, cartons_delivered: 1, erbil_arrived_at: '2026-12-14' },
    // delivered_at is the authoritative delivered-row exclusion.
    { id: 'item-erbil-dubai-delivered', gc_code: 'GC-ERB-DXB-DELIVERED', customer_label: 'Already delivered', item_type: 'TEXTILES', boxes: 2, pieces: 2, weight_kg: 4, cartons_expected: 2, cartons_in_erbil: 2, cartons_delivered: 2, delivered_at: '2026-12-15', erbil_arrived_at: '2026-12-14' },
    // Equal received/delivered cartons without a timestamp catches the old `|| boxes` phantom fallback.
    { id: 'item-erbil-dubai-zero', gc_code: 'GC-ERB-DXB-ZERO', customer_label: 'No cartons remaining', item_type: 'TEXTILES', boxes: 77, pieces: 7, weight_kg: 7, cartons_expected: 2, cartons_in_erbil: 2, cartons_delivered: 2, erbil_arrived_at: '2026-12-14' },
  ],
  'load-erbil-china-arrived': [
    { id: 'item-erbil-china', gc_code: 'GC-ERB-CHN', customer_label: 'China arrived', item_type: 'MACHINES', boxes: 4, pieces: 8, weight_kg: 40, cbm: 2.1, cartons_expected: 4, cartons_in_erbil: 4, cartons_delivered: 0, erbil_arrived_at: '2026-12-14' },
  ],
  'load-erbil-usa-arrived': [
    { id: 'item-erbil-usa', gc_code: 'GC-ERB-USA', customer_label: 'USA arrived', item_type: 'SHOES', boxes: 3, pieces: 6, weight_kg: 12, cartons_expected: 3, cartons_in_erbil: 3, cartons_delivered: 0, erbil_arrived_at: '2026-12-14' },
  ],
  'load-erbil-dubai-closed': [
    { id: 'item-erbil-closed', gc_code: 'GC-ERB-CLOSED', customer_label: 'Dubai closed', item_type: 'PARTS', boxes: 1, pieces: 1, weight_kg: 2, cartons_expected: 1, cartons_in_erbil: 1, cartons_delivered: 0, erbil_arrived_at: '2026-12-13' },
  ],
}

const HTML = `<!doctype html><html lang="ku" dir="rtl"><head><meta charset="utf-8"><title>Warehouse isolated fixture</title></head><body><main id="view" class="view"></main></body></html>`

async function makePage(browser, width = 390) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, locale: 'en-US' })
  const page = await context.newPage()
  await context.route('**/*', route => route.abort())
  await page.addInitScript(({ loads, details }) => {
    const state = { can: { money: false, origins: ['dubai', 'china', 'usa'] }, loads: [] }
    const calls = []
    let held, resume
    const failures = Object.create(null)
    const failuresById = Object.create(null)
    const clone = (v) => JSON.parse(JSON.stringify(v))
    // Production routeOf intentionally defaults malformed/legacy rows to Dubai. The warehouse
    // module must still inspect the authoritative raw origin before accepting a row, so these
    // fallback rows can never silently appear in Dubai stock.
    const routeOf = (load) => ({ origin: load.origin || 'dubai', mode: load.mode || 'land', unit: load.mode === 'sea' ? 'cbm' : 'kg' })
    const day = (value) => value ? String(value).slice(0, 10) : '—'
    const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
    const name = { dubai: 'Dubai', china: 'China', usa: 'USA', erbil: 'Erbil' }
    window.__warehouseMock = {
      calls,
      failures,
      // A short fixed delay can elapse before WebKit reports the click.
      // Keep the request pending until the test has observed the loading UI.
      hold(id) { held = id },
      get pending() { return Boolean(resume) },
      release() {
        if (!resume) throw new Error('Expected a pending warehouse request')
        const done = resume
        held = resume = null
        done()
        return new Promise(resolve => requestAnimationFrame(() => resolve()))
      },
      failNext(view, count = 1) { failures[view] = count },
      failNextId(id, count = 1) { failuresById[id] = count },
      reset() { calls.length = 0 },
    }
    window.gcStaffLoadTab = (tab) => {
      calls.push({ type: 'staff-tab', tab })
      // The production shell owns this router. In the isolated fixture, route warehouse tabs
      // back into the real module so branch/back navigation is exercised end to end.
      if (window.gcCargoSections && (tab === 'warehouses' || /^wh-/.test(tab))) {
        return window.gcCargoSections.render(tab, { warehouses: window.__legacyWarehouses, shipments: window.__legacyShipments })
      }
      return undefined
    }
    window.gcLandManifestOpen = () => calls.push({ type: 'legacy-manifest' })
    window.__warehouseKit = {
      state,
      ROUTES: { dubai: ['land'], china: ['sea'], usa: ['land'] },
      MODE: { land: ['land', 'Land', '🚚', 'Land'], sea: ['sea', 'Sea', '🚢', 'Sea'] },
      esc, num: (v, d = 0) => Number(v || 0).toFixed(d).replace(/\.0+$/, ''),
      routeOf,
      cbm: (v) => `${Number(v || 0).toFixed(3)} CBM`,
      kg: (v) => `${Number(v || 0).toFixed(1)} kg`,
      ltr: (v) => String(v ?? ''),
      oName: (v) => name[v] || String(v || ''),
      day, dispatchTime: day,
      fitTables: () => {},
      requestView: path => window.gcCargoKit.api(path),
      usd: (v) => Number(v || 0), U: (v) => `$${v}`,
      routeBadge: (load) => `<span class="mock-route">${esc(name[routeOf(load).origin] || routeOf(load).origin)}</span>`,
      statusPill: (status) => `<span class="mock-status">${esc(status)}</span>`,
      payPill: (status) => `<span>${esc(status || 'pending')}</span>`,
      opsBar: () => '',
      bindOps: () => {},
      kuError: (message) => String(message || 'error'),
      toast: (...args) => calls.push({ type: 'toast', args }),
      fail: (error) => calls.push({ type: 'fail', error: String(error?.message || error) }),
      openLoadFrom: async (id) => calls.push({ type: 'open-load', id }),
      openItem: async (id) => calls.push({ type: 'open-item', id }),
      receive: async (load) => calls.push({ type: 'receive', id: load.id }),
      rerender: async () => calls.push({ type: 'rerender' }),
      renderRegion: async () => calls.push({ type: 'render-region' }),
      api: async (request) => {
        const url = new URL(request, 'https://isolated.test')
        const view = url.searchParams.get('view')
        const place = url.searchParams.get('place')
        const origin = url.searchParams.get('origin') || place
        const active = loads.filter(l => l.origin === origin &&
          (place === 'erbil' ? ['shipped','arrived'].includes(l.status) : l.status === 'receiving'))
        const id = active[0]?.id
        calls.push({ type: 'api', view, id, place, origin })
        if (held && (held === id || held === view)) await new Promise(resolve => { resume = resolve })
        if (failures[view] > 0) {
          failures[view]--
          throw new Error(`mock ${view} failure`)
        }
        if (failuresById[id] > 0) {
          failuresById[id]--
          throw new Error(`mock ${id} failure`)
        }
        if (view === 'warehouse') {
          const items = active.flatMap(l => (details[l.id] || []).map(i => ({...i,load_id:l.id})))
          return clone({ok:true, place, origin, items, next:null, can:state.can,
            loads:active.map(l => ({...l,stock_cartons:l.id==='load-erbil-dubai-arrived'?2:l.boxes}))})
        }
        throw new Error(`unexpected mock request: ${request}`)
      },
    }
    window.__legacyWarehouses = async (location) => {
      calls.push({ type: 'legacy-warehouses', location })
      const place = String(location).toLowerCase().includes('erbil') ? 'erbil' : 'dubai'
      document.getElementById('view').innerHTML = `<div data-warehouse-history="${place}" data-legacy-location="${esc(location)}"><button class="btn" data-legacy-back>legacy back</button><p>مێژووی وەرگرتن</p></div>`
    }
    window.__legacyShipments = async () => calls.push({ type: 'legacy-shipments' })
  }, { loads: LOADS, details: DETAILS })
  // addInitScript runs on navigation, not on setContent. Use a routed localhost document so the
  // mocks exist before the real module is injected and sessionStorage remains available to the
  // real module's per-warehouse/source memory, while keeping this fixture completely offline.
  await page.route('http://warehouse-fixture.test/', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: HTML }))
  await page.goto('http://warehouse-fixture.test/')
  await page.addStyleTag({ path: STAFF_CSS })
  await page.addStyleTag({ path: MODULE_CSS })
  await page.addScriptTag({ path: LOADS_MODULE })
  await page.evaluate(() => {
    const {lineWeight, weightTitle, listWeight, weightSummary, originPhase} = window.gcCargoKit
    window.gcCargoKit = {...window.__warehouseKit, lineWeight, weightTitle, listWeight, weightSummary, originPhase}
  })
  await page.addScriptTag({ path: MODULE })
  return { context, page }
}

async function renderHub(page) {
  await page.evaluate(() => window.gcCargoSections.render('warehouses', {
    shipments: window.__legacyShipments,
    warehouses: window.__legacyWarehouses,
  }))
  await page.waitForSelector('[data-warehouse-place]', { timeout: 4000 })
}

async function texts(page, selector = 'body') {
  return page.locator(selector).innerText().catch(() => '')
}
async function clickAndWait(page, selector) {
  await page.locator(selector).click()
  await page.waitForTimeout(20)
}
async function codes(page) {
  return await page.locator('body').innerText()
}
async function assertOnly(text, allowed, forbidden, label) {
  const good = allowed.every((value) => text.includes(value))
  const clean = forbidden.every((value) => !text.includes(value))
  check(label, good && clean, `text=${JSON.stringify(text.slice(0, 500))}`)
}

async function contractChecks(browserName, browser) {
  console.log(`\nWarehouse contract checks (${browserName})`)
  const { context, page } = await makePage(browser, 390)
  try {
    await renderHub(page)
    const places = await page.locator('[data-warehouse-place]').evaluateAll((buttons) => buttons.map((b) => b.getAttribute('data-warehouse-place')))
    check('hub has exactly four warehouse choices', places.length === 4 && places.join(',') === 'dubai,china,usa,erbil', places.join(','))

    // Non-Erbil branches are origin-locked receiving stock. Cancelled and shipped records are
    // deliberately present in the same API response to ensure filtering is not just UI labels.
    for (const origin of ['dubai', 'china', 'usa']) {
      await renderHub(page)
      await clickAndWait(page, `[data-warehouse-place="${origin}"]`)
      await page.waitForSelector('[data-warehouses-back]', { timeout: 4000 })
      const branchText = await codes(page)
      const keep = origin === 'dubai' ? ['GC-DXB-KEEP', 'DXB-101'] : origin === 'china' ? ['GC-CHN-KEEP', 'CHN-202'] : ['GC-USA-KEEP', 'USA-303']
      const other = ['GC-DXB-KEEP', 'GC-CHN-KEEP', 'GC-USA-KEEP', 'GC-UNKNOWN-MUST-NOT-ROUTE', 'GC-MISSING-ORIGIN-MUST-NOT-ROUTE', 'DXB-CANCELLED', 'CHN-CANCELLED', 'DXB-SHIPPED', 'ERB-CANCELLED'].filter((code) => !keep.includes(code))
      await assertOnly(branchText, keep, other, `${origin} stock is receiving-only and origin-locked`)
      check(`${origin} branch exposes a back-to-four-warehouses control`, await page.locator('[data-warehouses-back]').count() === 1)
      const measure = await page.locator(`tr[data-item="item-${origin}-stock"] td`).nth(5).textContent()
      const expected = { dubai: '12.5 kg', china: '1.250 CBM', usa: '—' }
      check(`${origin} stock keeps origin kg, missing measurements and CBM separate from Erbil kg`, measure === expected[origin], measure)
    }

    // The Erbil entry first opens a source chooser, not a merged stock/search view.
    await renderHub(page)
    await clickAndWait(page, '[data-warehouse-place="erbil"]')
    await page.waitForSelector('[data-warehouse-origin]', { timeout: 4000 })
    const origins = await page.locator('[data-warehouse-origin]').evaluateAll((buttons) => buttons.map((b) => b.getAttribute('data-warehouse-origin')))
    check('Erbil starts with exactly three origin choices', origins.length === 3 && origins.join(',') === 'dubai,china,usa', origins.join(','))
    check('Erbil source chooser has no stock rows before an origin is chosen', await page.locator('[data-item], tr[data-item], .gcs-wh-load').count() === 0)

    for (const origin of ['dubai', 'china', 'usa']) {
      await renderHub(page)
      await clickAndWait(page, '[data-warehouse-place="erbil"]')
      await page.waitForSelector(`[data-warehouse-origin="${origin}"]`)
      await clickAndWait(page, `[data-warehouse-origin="${origin}"]`)
      await page.waitForTimeout(80)
      const sourceText = await codes(page)
      const keep = origin === 'dubai' ? ['GC-ERB-DXB-PARTIAL', 'DXB-ONWAY', 'DXB-ARRIVED'] : origin === 'china' ? ['GC-ERB-CHN', 'CHN-ONWAY', 'CHN-ARRIVED'] : ['GC-ERB-USA', 'USA-ONWAY', 'USA-ARRIVED']
      const forbidden = ['GC-ERB-DXB-PARTIAL', 'GC-ERB-CHN', 'GC-ERB-USA', 'DXB-ONWAY', 'CHN-ONWAY', 'USA-ONWAY', 'DXB-CLOSED', 'ERB-CANCELLED'].filter((value) => !keep.includes(value))
      await assertOnly(sourceText, keep, forbidden, `Erbil ${origin} stock, on-way chips, and counts are origin-only`)
      check(`Erbil ${origin} separates inbound loads from warehouse KPIs`,
        await page.locator('.gcs-onway [data-open-load]').count() === (origin === 'dubai' ? 2 : 1)
        && (await page.locator('.gcs-kpi .kpi strong').first().innerText()) === '1')
      check(`Erbil ${origin} view has a source back control`, await page.locator('[data-erbil-sources-back]').count() === 1)
      check(`Erbil ${origin} excludes delivered and zero-remaining rows`, !sourceText.includes('GC-ERB-DXB-DELIVERED') && !sourceText.includes('GC-ERB-DXB-ZERO'))
      if (origin === 'dubai') {
        check('partial-delivery stock uses remaining cartons and no boxes fallback', sourceText.includes('GC-ERB-DXB-PARTIAL') && !sourceText.includes('99'))
      }
    }

    // The source back control returns to the three-origin chooser; the warehouse back returns to hub.
    await renderHub(page)
    await clickAndWait(page, '[data-warehouse-place="erbil"]')
    await clickAndWait(page, '[data-warehouse-origin="china"]')
    await page.waitForSelector('[data-erbil-sources-back]', { timeout: 4000 })
    await clickAndWait(page, '[data-erbil-sources-back]')
    check('Erbil source back returns to exactly three source choices', await page.locator('[data-warehouse-origin]').count() === 3 && await page.locator('[data-warehouses-back]').count() === 1)
    await clickAndWait(page, '[data-warehouses-back]')
    check('warehouse back returns to the four-choice hub', await page.locator('[data-warehouse-place]').count() === 4 && await page.locator('[data-warehouse-origin]').count() === 0)

    // Search state must not leak from one warehouse/source to another.
    await clickAndWait(page, '[data-warehouse-place="dubai"]')
    await page.waitForSelector('[data-wh-q]')
    await page.evaluate(() => {
      const input = document.querySelector('[data-wh-q]')
      input.value = 'GC-DXB-KEEP'
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await page.waitForFunction(() => document.body.innerText.includes('GC-DXB-KEEP'), null, { timeout: 4000 })
    check('Dubai search narrows its own list', (await codes(page)).includes('GC-DXB-KEEP'))
    await clickAndWait(page, '[data-warehouses-back]')
    await clickAndWait(page, '[data-warehouse-place="china"]')
    await page.waitForSelector('[data-wh-q]')
    const chinaAfterDubaiSearch = await codes(page)
    check('warehouse search query does not leak between branches', chinaAfterDubaiSearch.includes('GC-CHN-KEEP') && !chinaAfterDubaiSearch.includes('GC-DXB-KEEP'))

    // A delayed old warehouse request must not paint over the warehouse chosen afterwards.
    await renderHub(page)
    await page.evaluate(() => window.__warehouseMock.hold('load-dubai-receiving'))
    await clickAndWait(page, '[data-warehouse-place="dubai"]')
    // The branch starts with a loading marker and has no back button until its response. Render
    // the hub directly while that request is pending, then choose China from the new hub.
    await page.waitForFunction(() => window.__warehouseMock.pending, null, { timeout: 4000 })
    await page.waitForSelector('[data-warehouse-loading]', { timeout: 1000 })
    await renderHub(page)
    await clickAndWait(page, '[data-warehouse-place="china"]')
    await page.waitForSelector('[data-wh-q]', { timeout: 4000 })
    await page.evaluate(() => window.__warehouseMock.release())
    const afterRace = await codes(page)
    check('stale Dubai response cannot replace the chosen China view', afterRace.includes('GC-CHN-KEEP') && !afterRace.includes('GC-DXB-KEEP') && !afterRace.includes('Dubai stock'))

    // The same race with a rejected stock request: the rejection must be suppressed once
    // staff has selected another warehouse, rather than painting an error over China.
    await renderHub(page)
    await page.evaluate(() => {
      window.__warehouseMock.hold('load-dubai-receiving')
      window.__warehouseMock.failNextId('load-dubai-receiving')
    })
    await clickAndWait(page, '[data-warehouse-place="dubai"]')
    await page.waitForFunction(() => window.__warehouseMock.pending, null, { timeout: 4000 })
    await page.waitForSelector('[data-warehouse-loading]', { timeout: 1000 })
    await renderHub(page)
    await clickAndWait(page, '[data-warehouse-place="china"]')
    await page.waitForSelector('[data-wh-q]', { timeout: 4000 })
    await page.evaluate(() => window.__warehouseMock.release())
    const afterRejectedRace = await codes(page)
    check('stale rejected Dubai response cannot replace the chosen China view', afterRejectedRace.includes('GC-CHN-KEEP') && !afterRejectedRace.includes('ئەم بەشە نەکرایەوە') && !afterRejectedRace.includes('GC-DXB-KEEP'))

    // A non-cargo page does not update kit.state.ctx. The connected loading marker must still
    // suppress an old warehouse failure and leave that unrelated page intact.
    await renderHub(page)
    await page.evaluate(() => {
      window.__warehouseMock.hold('load-dubai-receiving')
      window.__warehouseMock.failNextId('load-dubai-receiving')
    })
    await clickAndWait(page, '[data-warehouse-place="dubai"]')
    await page.waitForFunction(() => window.__warehouseMock.pending, null, { timeout: 4000 })
    await page.waitForSelector('[data-warehouse-loading]', { timeout: 1000 })
    await page.evaluate(() => { document.getElementById('view').innerHTML = '<p data-unrelated-page>OTHER MODULE</p>' })
    await page.evaluate(() => window.__warehouseMock.release())
    check('stale warehouse rejection cannot replace a non-cargo page', await page.locator('[data-unrelated-page]').count() === 1 && !(await codes(page)).includes('ئەم بەشە نەکرایەوە'))

    // Search memory is keyed by source as well as warehouse. A Dubai Erbil query must not bleed
    // into China, and returning to Dubai restores only Dubai’s own query.
    await renderHub(page)
    await clickAndWait(page, '[data-warehouse-place="erbil"]')
    await clickAndWait(page, '[data-warehouse-origin="dubai"]')
    await page.waitForSelector('[data-wh-q]', { timeout: 4000 })
    await page.evaluate(() => {
      const input = document.querySelector('[data-wh-q]')
      input.value = 'GC-ERB-DXB-PARTIAL'
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await page.waitForFunction(() => document.body.innerText.includes('GC-ERB-DXB-PARTIAL'), null, { timeout: 4000 })
    await page.locator('[data-warehouse-origin="china"]').click()
    await page.waitForSelector('[data-wh-q]', { timeout: 4000 })
    const chinaSourceText = await codes(page)
    check('Erbil source search memory is isolated per origin', chinaSourceText.includes('GC-ERB-CHN') && !chinaSourceText.includes('GC-ERB-DXB-PARTIAL'))
    await page.locator('[data-warehouse-origin="dubai"]').click()
    await page.waitForSelector('[data-wh-q]', { timeout: 4000 })
    check('returning to an Erbil source restores only its own query', await page.locator('[data-wh-q]').inputValue() === 'GC-ERB-DXB-PARTIAL')

    // Search must not destroy the row being tapped, or migrate to another
    // staff login on a shared warehouse device.
    await page.evaluate(() => { window.gcStaffIdentity = {id:'alpha'}; window.__warehouseMock.reset() })
    await renderHub(page)
    await page.locator('[data-warehouse-place=dubai]').click()
    const field = page.locator('[data-wh-q]')
    await field.fill('FABRIC')
    const result = page.locator('tr[data-item="item-dubai-stock"]')
    await result.click()
    await result.press('Enter')
    await page.locator('[data-receive-load]').click()
    await page.locator('[data-open-load]').click()
    const actions = await page.evaluate(() => window.__warehouseMock.calls)
    check('one branch request covers stock, search and blur', actions.filter(a => a.type === 'api').length === 1)
    check('tap and keyboard activate the correct result exactly once each',
      actions.filter(a => a.type === 'open-item' && a.id === 'item-dubai-stock').length === 2)
    check('open and receive target the load of the filtered row',
      ['open-load','receive'].every(type => actions.filter(a => a.type === type && a.id === 'load-dubai-receiving').length === 1))
    await page.evaluate(() => window.__warehouseMock.hold('warehouse'))
    await page.locator('[data-sec-reload]').click()
    await page.waitForFunction(() => window.__warehouseMock.pending, null, {timeout:4000})
    await page.evaluate(() => { window.gcStaffIdentity = {id:'beta'}; return window.__warehouseMock.release() })
    check('a previous login cannot populate the new login with a late reply', await page.locator('tr[data-item]').count() === 0)
    await renderHub(page)
    await page.locator('[data-warehouse-place=dubai]').click()
    await field.waitFor()
    check('the same warehouse starts clean for another staff member', await field.inputValue() === '')

    // Existing stock/receipt toggles remain available, and the legacy receipt handler is called
    // only after the receipt tab is selected.
    await renderHub(page)
    await page.evaluate(() => sessionStorage.removeItem('gcSections:wh:dubai'))
    await clickAndWait(page, '[data-warehouse-place="dubai"]')
    await page.waitForSelector('[data-wv="stock"]')
    check('non-Erbil branch retains stock and receipts tabs', await page.locator('[data-wv="stock"]').count() === 1 && await page.locator('[data-wv="receipts"]').count() === 1)
    await page.locator('[data-wv="receipts"]').click()
    await page.waitForTimeout(120)
    const receiptText = await codes(page)
    const receiptCalls = await page.evaluate(() => window.__warehouseMock.calls.filter((call) => call.type === 'legacy-warehouses'))
    check('receipt tab keeps its localized label and delegates to the legacy handler', receiptText.includes('مێژووی وەرگرتن') && receiptCalls.length >= 1)

    // Erbil’s general receipt history is still reachable, but switching back to stock returns to
    // the three-source chooser rather than inventing a merged all-origins stock page.
    await renderHub(page)
    await clickAndWait(page, '[data-warehouse-place="erbil"]')
    await page.locator('[data-erbil-history]').click()
    await page.waitForSelector('[data-warehouse-history="erbil"]', { timeout: 4000 })
    await page.locator('[data-wv="stock"]').click()
    await page.waitForSelector('[data-warehouse-origin]', { timeout: 4000 })
    check('general Erbil history stock switch returns to the three-source chooser', await page.locator('[data-warehouse-origin]').count() === 3 && await page.locator('[data-warehouse-history="erbil"]').count() === 0)
  } finally {
    await context.close()
  }
}

async function failureAndResponsiveChecks(browserName, browser) {
  console.log(`\nWarehouse resilience and screenshots (${browserName})`)
  const { context, page } = await makePage(browser, 390)
  try {
    await renderHub(page)
    await page.evaluate(() => window.__warehouseMock.hold('warehouse'))
    await page.evaluate(() => window.__warehouseMock.failNext('warehouse'))
    await page.locator('[data-warehouse-place="dubai"]').click()
    await page.waitForFunction(() => window.__warehouseMock.pending, null, { timeout: 4000 })
    await page.waitForSelector('[data-warehouse-loading]', { timeout: 1000 })
    await page.evaluate(() => window.__warehouseMock.release())
    await page.waitForSelector('[data-retry], [data-sec-reload]', { timeout: 4000 })
    const failedText = await codes(page)
    const retryControls = page.locator('[data-retry], [data-sec-reload]')
    check('warehouse failure renders a retry/reload affordance', /بار نەبوون|دووبارە|نوێکردنەوە|retry|reload/i.test(failedText) && await retryControls.count() > 0, failedText.slice(0, 240))
    if (await retryControls.count()) {
      await retryControls.first().click()
      await page.waitForSelector('[data-wh-q]', { timeout: 4000 })
      check('warehouse retry recovers the real stock view', (await codes(page)).includes('GC-DXB-KEEP'))
    } else {
      check('warehouse retry recovers the real stock view', false, 'no retry control was rendered')
      await renderHub(page)
    }

    // Empty is a normal state, not an exception. Replace the API's loads response in the isolated
    // mock, render the branch, and assert the module shows an empty state.
    await page.evaluate(() => {
      const original = window.gcCargoKit.api
      window.gcCargoKit.api = async (request) => {
        const url = new URL(request, 'https://isolated.test')
        if (url.searchParams.get('view') === 'warehouse') return { ...(await original(request)), items: [], loads: [] }
        return original(request)
      }
    })
    await renderHub(page)
    await page.locator('[data-warehouse-place="dubai"]').click()
    await page.waitForTimeout(250)
    const emptyText = await codes(page)
    check('empty warehouse response renders an explicit empty state', /بەتاڵ|هیچ|empty/i.test(emptyText))
  } finally {
    await context.close()
  }

  // Screenshot every requested CSS width in both engines. The screenshot fixture is a clean hub,
  // not a production/authenticated page; files stay under /tmp and are never repo artifacts.
  for (const width of [320, 360, 390, 430, 768]) {
    const fixture = await makePage(browser, width)
    try {
      await renderHub(fixture.page)
      await fixture.page.screenshot({ path: join(OUT, `warehouse-hub-${browserName}-${width}.png`), fullPage: true })
      check(`${browserName} ${width}px warehouse hub screenshot captured`, fs.existsSync(join(OUT, `warehouse-hub-${browserName}-${width}.png`)))
    } finally {
      await fixture.context.close()
    }
  }
}

const engines = [
  ['chromium', chromium],
  ['webkit', webkit],
]
const selected = (process.env.GC_BROWSER_ENGINES || 'chromium,webkit').split(',')
if (selected.some(name => !engines.some(([key]) => key === name))) throw new Error('Unknown browser engine')
for (const [name, launcher] of engines) {
  if (!selected.includes(name)) continue
  const browser = await launcher.launch(name === 'chromium' ? { executablePath: process.env.CHROMIUM_PATH } : {})
  try {
    await contractChecks(name, browser)
    await failureAndResponsiveChecks(name, browser)
  } finally {
    await browser.close()
  }
}

if (failures) {
  console.error(`\n${failures} warehouse check(s) failed.`)
  process.exit(1)
}
console.log(`\nAll warehouse checks passed. Screenshots: ${OUT}`)
