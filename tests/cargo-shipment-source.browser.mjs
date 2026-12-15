#!/usr/bin/env node
/**
 * Unified cargo/shipment source browser contract test.
 *
 * This suite is intentionally standalone and offline. It loads the checked-in cargo sections
 * module and real styles, while gcCargoKit, gcStaffLoadTab, shipmentData, and shipmentOpen are
 * browser-only mocks. The fixture has no credentials, no Supabase session, and no write route.
 *
 * Usage:
 *   PLAYWRIGHT_PACKAGE=/home/ubuntu/.npm/_npx/d537ee5ee2a13f03/node_modules/playwright \
 *     node tests/cargo-shipment-source.browser.mjs 2>&1 | tee /tmp/cargo-source-regression.log
 */
import { createRequire } from 'node:module'
import fs from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const playwright = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright')
const { chromium, webkit } = playwright

const ROOT = join(fileURLToPath(new URL('..', import.meta.url)))
const MODULE = join(ROOT, 'gc-cargo-sections-20261213.js')
const STAFF_CSS = join(ROOT, 'staff-os-v5.css')
const MODULE_CSS = join(ROOT, 'gc-cargo-sections-20261213.css')
for (const file of [MODULE, STAFF_CSS, MODULE_CSS]) {
  if (!fs.existsSync(file)) throw new Error(`Missing fixture asset: ${file}`)
}

let failures = 0
let checks = 0
const check = (label, passed, detail = '') => {
  checks++
  if (passed) console.log(`  ✓ ${label}`)
  else {
    failures++
    console.error(`FAIL ${label}${detail ? ` — ${detail}` : ''}`)
  }
}
const bodyText = (page) => page.locator('body').innerText().catch(() => '')
const wait = (ms) => pageWait(ms)
const pageWait = (ms) => new Promise(resolve => setTimeout(resolve, ms))

// Real IDs are deliberately not GC codes. The module must use these IDs in data-* hooks and
// tracking_id/customer_gc_code only for the visible native-shipment label.
const LOADS = [
  { id: 'load-dubai-receiving', load_code: 'MIX-DUBAI-LOAD', status: 'receiving', origin: 'dubai', mode: 'land', opened_at: '2026-12-10', boxes: 5, lines: 1 },
  { id: 'load-dubai-shipped', load_code: 'DXB-SHIPPED-LOAD', status: 'shipped', origin: 'dubai', mode: 'land', shipped_at: '2026-12-09', boxes: 4, lines: 1 },
  { id: 'load-dubai-arrived', load_code: 'DXB-ARRIVED-LOAD', status: 'arrived', origin: 'dubai', mode: 'land', arrived_at: '2026-12-11', boxes: 17, lines: 2 },
  { id: 'load-dubai-closed', load_code: 'DXB-CLOSED-LOAD', status: 'closed', origin: 'dubai', mode: 'land', arrived_at: '2026-12-12', boxes: 0, lines: 0 },
  { id: 'load-china-transit', load_code: 'CHN-TRANSIT-LOAD', status: 'shipped', origin: 'china', mode: 'sea', shipped_at: '2026-12-09', boxes: 6, lines: 1, cbm: 1.4 },
  { id: 'load-china-arrived', load_code: 'CHN-ARRIVED-LOAD', status: 'arrived', origin: 'china', mode: 'sea', arrived_at: '2026-12-11', boxes: 2, lines: 1, cbm: 0.4 },
  { id: 'load-usa-receiving', load_code: 'USA-RECEIVING-LOAD', status: 'receiving', origin: 'usa', mode: 'land', opened_at: '2026-12-12', boxes: 7, lines: 1 },
  { id: 'load-unknown-origin', load_code: 'UNKNOWN-ORIGIN-LOAD', status: 'receiving', origin: 'mars', mode: 'land', opened_at: '2026-12-12', boxes: 9, lines: 1 },
]

const DETAILS = {
  // DB-confirmed shape: one receiving load exists, but it has no stock rows. The branch must
  // still explain related shipped/arrived/closed loads instead of claiming there are no loads.
  'load-dubai-receiving': [],
  'load-dubai-arrived': [
    { id: 'item-dubai-arrived-a', gc_code: 'GC-DXB-ARRIVED-A', customer_label: 'Dubai arrived A', item_type: 'TEXTILES', boxes: 9, pieces: 18, weight_kg: 30, created_at: '2026-12-11' },
    { id: 'item-dubai-arrived-b', gc_code: 'GC-DXB-ARRIVED-B', customer_label: 'Dubai arrived B', item_type: 'TEXTILES', boxes: 8, pieces: 16, weight_kg: 27, created_at: '2026-12-11' },
  ],
  'load-dubai-closed': [],
  'load-usa-receiving': [{ id: 'item-usa', gc_code: 'GC-USA-STOCK', customer_label: 'USA stock', item_type: 'SHOES', boxes: 7, pieces: 14, weight_kg: 28, created_at: '2026-12-12' }],
}

const SHIPMENTS_PAGE_1 = [
  // Canonical origin_key wins over the contradictory legacy origin_warehouse.
  { id: 'shipment-dubai-cancelled', tracking_id: 'TRK-DXB-CANCEL', origin_key: 'dubai', origin_warehouse: 'china', dest_key: 'erbil', destination_warehouse: 'usa', status: 'cancelled', created_at: '2026-12-08', cargo_description: 'Dubai cancelled' },
  { id: 'shipment-china-transit', tracking_id: 'TRK-CHN-TRANSIT', origin_key: 'china', origin_warehouse: 'dubai', dest_key: 'erbil', destination_warehouse: 'usa', status: 'in_transit', created_at: '2026-12-09', dispatched_at: '2026-12-10', cargo_description: 'China transit' },
  { id: 'shipment-usa-received', tracking_id: 'TRK-USA-RECEIVED', origin_key: 'usa', origin_warehouse: 'china', dest_key: 'erbil', destination_warehouse: 'dubai', status: 'received_origin', created_at: '2026-12-10', cargo_description: 'USA received' },
  { id: 'shipment-erbil-delivered', tracking_id: 'TRK-DELIVERED-ERBIL', origin_key: 'dubai', origin_warehouse: 'china', dest_key: 'erbil', destination_warehouse: 'usa', status: 'delivered', created_at: '2026-12-11', cargo_description: 'Delivered Erbil' },
  { id: 'shipment-unknown-origin', tracking_id: 'TRK-UNKNOWN-ORIGIN', origin_key: 'mars', origin_warehouse: 'dubai', dest_key: 'erbil', destination_warehouse: 'dubai', status: 'in_transit', created_at: '2026-12-11', cargo_description: 'Unknown origin must be excluded' },
  { id: 'shipment-dubai-mix', tracking_id: 'MIX-DUBAI-SHIP', origin_key: 'dubai', origin_warehouse: 'china', dest_key: 'erbil', status: 'in_transit', created_at: '2026-12-12', cargo_description: 'MIX-DUBAI native source' },
  { id: 'shipment-page-duplicate', tracking_id: 'TRK-PAGE-DUP', origin_key: 'dubai', origin_warehouse: 'china', dest_key: 'erbil', status: 'in_transit', created_at: '2026-12-12', cargo_description: 'page duplicate' },
]
const SHIPMENTS_PAGE_2 = [
  { id: 'shipment-page-duplicate', tracking_id: 'TRK-PAGE-DUP-UPDATED', origin_key: 'dubai', origin_warehouse: 'china', dest_key: 'erbil', status: 'in_transit', created_at: '2026-12-12', cargo_description: 'page duplicate newer copy' },
  { id: 'shipment-page-two', tracking_id: 'TRK-PAGE-TWO', origin_key: 'dubai', origin_warehouse: 'china', dest_key: 'erbil', status: 'in_transit', created_at: '2026-12-13', cargo_description: 'page two native shipment' },
]

const HTML = '<!doctype html><html lang="ku" dir="rtl"><head><meta charset="utf-8"><title>Cargo source isolated fixture</title></head><body class="gc-staff-page"><main id="view" class="view"></main></body></html>'

async function makePage(browser, width = 390) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, locale: 'en-US' })
  const page = await context.newPage()
  const requestMethods = []
  page.on('request', request => requestMethods.push(request.method()))
  await page.addInitScript(({ loads, details, pageOne, pageTwo }) => {
    const clone = value => JSON.parse(JSON.stringify(value))
    const state = { can: { money: false, origins: ['dubai', 'china', 'usa'] }, loads: [], ctx: '' }
    const calls = []
    const apiCalls = []
    const shipmentCalls = []
    let failLoads = 0
    let malformedLoads = 0
    let failShipments = 0
    let malformedShipments = 0
    let delayNextShipment = 0
    const delaysByPage = Object.create(null)
    const names = { dubai: 'Dubai', china: 'China', usa: 'USA', erbil: 'Erbil' }
    const options = () => ({ shipmentData: window.__legacyShipmentData, shipmentOpen: window.__legacyShipmentOpen, shipments: window.__legacyShipments, warehouses: window.__legacyWarehouses })
    const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

    window.__cargoMock = {
      state, calls, apiCalls, shipmentCalls,
      failShipmentNext() { failShipments++ },
      malformedShipmentNext() { malformedShipments++ },
      failLoadsNext() { failLoads++ },
      malformedLoadsNext() { malformedLoads++ },
      delayShipmentNext(ms) { delayNextShipment = ms },
      setDelay(page, ms) { delaysByPage[page] = ms },
      resetCalls() { calls.length = 0; apiCalls.length = 0; shipmentCalls.length = 0 },
      sourceCounts() {
        return { loads: document.querySelectorAll('tr[data-load]').length, shipments: document.querySelectorAll('tr[data-shipment]').length }
      },
      writes: 0,
    }

    window.gcStaffLoadTab = tab => {
      calls.push({ type: 'staff-tab', tab })
      if (!window.gcCargoSections) return undefined
      if (tab === 'shipments' || tab === 'warehouses' || /^wh-/.test(tab)) return window.gcCargoSections.render(tab, options())
      if (/^loads-(china|dubai|usa|erbil)$/.test(tab)) return window.gcCargoSections.render(tab, options())
      return undefined
    }
    window.__legacyShipments = async () => { calls.push({ type: 'legacy-shipments' }) }
    window.__legacyWarehouses = async () => { calls.push({ type: 'legacy-warehouses' }) }
    window.__legacyShipmentOpen = async id => { calls.push({ type: 'shipment-open', id }); return { id } }
    window.__legacyShipmentData = async page => {
      const n = Number(page || 1)
      shipmentCalls.push(n)
      calls.push({ type: 'shipment-data', page: n })
      const delay = delaysByPage[n] || (delayNextShipment && (delayNextShipment = 0))
      if (delay) await new Promise(resolve => setTimeout(resolve, delay))
      if (failShipments > 0) { failShipments--; throw new Error('mock shipmentData failure') }
      if (malformedShipments > 0) { malformedShipments--; return { items: 'not-an-array', has_more: false, page: n } }
      return { items: clone(n === 2 ? pageTwo : pageOne), has_more: n === 1, page: n }
    }

    window.gcCargoKit = {
      state,
      ROUTES: { dubai: ['land'], china: ['sea'], usa: ['land'] },
      MODE: { land: ['land', 'Land', '🚚', 'Land'], sea: ['sea', 'Sea', '🚢', 'Sea'] },
      esc, num: (value, decimals = 0) => Number(value || 0).toFixed(decimals).replace(/\.0+$/, ''),
      routeOf: load => ({ origin: load.origin || 'mars', mode: load.mode || 'land', unit: load.mode === 'sea' ? 'cbm' : 'kg' }),
      cbm: value => `${Number(value || 0).toFixed(3)} CBM`,
      kg: value => `${Number(value || 0).toFixed(1)} kg`,
      ltr: value => String(value ?? ''),
      oName: value => names[value] || String(value || ''),
      day: value => value ? String(value).slice(0, 10) : '—',
      usd: value => Number(value || 0), U: value => `$${value}`,
      routeBadge: load => `<span class="mock-route">${esc(names[load.origin] || load.origin || '')}</span>`,
      statusPill: status => `<span class="mock-status">${esc(status)}</span>`,
      payPill: status => `<span>${esc(status || 'pending')}</span>`,
      opsBar: () => '', bindOps: () => {},
      kuError: message => String(message || 'error'),
      toast: (message, kind) => calls.push({ type: 'toast', message: String(message), kind }),
      fail: error => calls.push({ type: 'fail', error: String(error?.message || error) }),
      openLoadFrom: async (id) => calls.push({ type: 'open-load', id }),
      openItem: async (id) => calls.push({ type: 'open-item', id }),
      receive: async (load) => calls.push({ type: 'receive', id: load.id }),
      rerender: async () => calls.push({ type: 'rerender' }),
      renderRegion: async () => calls.push({ type: 'render-region' }),
      api: async request => {
        if (!String(request).startsWith('?view=')) { window.__cargoMock.writes++; throw new Error('unexpected write or non-read request') }
        const url = new URL(request, 'https://isolated.test')
        const view = url.searchParams.get('view')
        const id = url.searchParams.get('id')
        apiCalls.push({ view, id })
        if (view === 'loads') {
          if (failLoads > 0) { failLoads--; throw new Error('mock loads failure') }
          if (malformedLoads > 0) { malformedLoads--; return { can: clone(state.can), loads: { malformed: true } } }
          return { can: clone(state.can), loads: clone(loads) }
        }
        if (view === 'load') {
          const load = loads.find(item => item.id === id)
          return { can: clone(state.can), load: clone(load), items: clone(details[id] || []) }
        }
        throw new Error(`unexpected mock view ${view}`)
      },
    }
  }, { loads: LOADS, details: DETAILS, pageOne: SHIPMENTS_PAGE_1, pageTwo: SHIPMENTS_PAGE_2 })
  await page.route('http://cargo-source-fixture.test/', route => route.fulfill({ status: 200, contentType: 'text/html', body: HTML }))
  await page.goto('http://cargo-source-fixture.test/')
  await page.addStyleTag({ path: STAFF_CSS })
  await page.addStyleTag({ path: MODULE_CSS })
  await page.addScriptTag({ path: MODULE })
  return { context, page, requestMethods }
}

async function renderHub(page) {
  await page.evaluate(() => window.gcCargoSections.render('shipments', {
    shipmentData: window.__legacyShipmentData,
    shipmentOpen: window.__legacyShipmentOpen,
    shipments: window.__legacyShipments,
    warehouses: window.__legacyWarehouses,
  }))
  await page.waitForSelector('[data-place]', { timeout: 4000 })
}
async function openBranch(page, place) {
  await renderHub(page)
  await page.locator(`[data-place="${place}"]`).click()
  await page.waitForSelector('[data-branch-list]', { timeout: 4000 })
  await page.waitForTimeout(40)
}
async function openWarehouse(page, place) {
  await page.evaluate(() => window.gcCargoSections.render('warehouses', {
    shipmentData: window.__legacyShipmentData,
    shipmentOpen: window.__legacyShipmentOpen,
    shipments: window.__legacyShipments,
    warehouses: window.__legacyWarehouses,
  }))
  await page.waitForSelector('[data-warehouse-place]', { timeout: 4000 })
  await page.locator(`[data-warehouse-place="${place}"]`).click()
  await page.waitForSelector('[data-warehouse-shipments]', { timeout: 4000 })
  await page.waitForTimeout(40)
}
async function sourceCounts(page) {
  return page.evaluate(() => window.__cargoMock.sourceCounts())
}
async function callSnapshot(page) {
  return page.evaluate(() => ({ calls: window.__cargoMock.calls.slice(), apiCalls: window.__cargoMock.apiCalls.slice(), shipmentCalls: window.__cargoMock.shipmentCalls.slice(), writes: window.__cargoMock.writes }))
}
async function hasText(page, value) {
  return (await bodyText(page)).includes(value)
}

async function unifiedSourceChecks(browserName, browser) {
  console.log(`\nUnified source checks (${browserName})`)
  const { context, page, requestMethods } = await makePage(browser, 390)
  try {
    await renderHub(page)
    check('cargo entry is one unified shipments section with four branch choices', await page.locator('[data-place]').count() === 4 && await page.locator('[data-place]').evaluateAll(nodes => nodes.map(node => node.dataset.place).join(',')) === 'dubai,china,usa,erbil')

    await openBranch(page, 'dubai')
    let text = await bodyText(page)
    let counts = await sourceCounts(page)
    check('Dubai unified branch exposes both actual load and native shipment rows', counts.loads >= 3 && counts.shipments >= 4, JSON.stringify(counts))
    check('Dubai native cancellation is visible in All', text.includes('TRK-DXB-CANCEL') && text.includes('cancelled') || text.includes('هەڵوەشێنراوە'), text.slice(0, 500))
    check('unknown native origin is excluded from Dubai', !text.includes('TRK-UNKNOWN-ORIGIN'))
    check('Dubai canonical origin_key beats contradictory origin_warehouse', text.includes('TRK-DXB-CANCEL') && !text.includes('TRK-CHN-TRANSIT'))
    check('source assertions expose separate data-load and data-shipment hooks', await page.locator('tr[data-load]').count() > 0 && await page.locator('tr[data-shipment]').count() > 0 && await page.locator('tr[data-load][data-shipment]').count() === 0)
    const ids = await page.locator('tr[data-load], tr[data-shipment]').evaluateAll(rows => rows.map(row => ({ load: row.dataset.load || null, shipment: row.dataset.shipment || null })))
    check('rows use real fixture IDs rather than fabricated GC IDs', ids.every(row => (row.load || row.shipment) && !String(row.load || row.shipment).startsWith('GC-')))

    // Status filtering must operate over both source datasets. The cancelled native shipment is
    // not a load and therefore catches filters that only inspect gcCargoKit.state.loads.
    await page.locator('[data-st="cancelled"]').click()
    await page.waitForTimeout(30)
    text = await bodyText(page)
    counts = await sourceCounts(page)
    check('cancelled status filter includes the native shipment dataset', text.includes('TRK-DXB-CANCEL') && counts.shipments === 1 && counts.loads === 0, JSON.stringify(counts))

    // Search is also unified: the token is present in one real load code and one real tracking ID.
    await openBranch(page, 'dubai')
    await page.locator('[data-sec-q]').fill('MIX-DUBAI')
    await page.locator('[data-sec-q]').press('Enter')
    await page.waitForTimeout(40)
    counts = await sourceCounts(page)
    check('search filters and retains both load and native-shipment sources', counts.loads === 1 && counts.shipments === 1, JSON.stringify(counts))
    check('search result is the expected load and native shipment', await page.locator('tr[data-load="load-dubai-receiving"]').count() === 1 && await page.locator('tr[data-shipment="shipment-dubai-mix"]').count() === 1)

    await openBranch(page, 'china')
    text = await bodyText(page)
    check('China transit native shipment is in China by canonical origin_key', text.includes('TRK-CHN-TRANSIT') && !text.includes('TRK-DXB-CANCEL'))
    await openBranch(page, 'usa')
    text = await bodyText(page)
    check('USA received native shipment is in USA by canonical origin_key', text.includes('TRK-USA-RECEIVED') && !text.includes('TRK-CHN-TRANSIT'))
    await openBranch(page, 'erbil')
    text = await bodyText(page)
    check('delivered Erbil native shipment is visible in the inbound unified branch', text.includes('TRK-DELIVERED-ERBIL'))
    await page.locator('[data-st="closed"]').click()
    await page.waitForTimeout(30)
    check('delivered Erbil shipment maps to the closed filter', (await bodyText(page)).includes('TRK-DELIVERED-ERBIL'))

    // Pagination must request page two, deduplicate by native id, and keep actual row hooks.
    await openBranch(page, 'dubai')
    await page.locator('[data-more-shipments]').click()
    await page.waitForTimeout(80)
    check('page two native shipment data was requested', (await callSnapshot(page)).shipmentCalls.includes(2))
    check('page two adds its new native shipment', await page.locator('tr[data-shipment="shipment-page-two"]').count() === 1)
    check('pagination deduplicates by shipment id', await page.locator('tr[data-shipment="shipment-page-duplicate"]').count() === 1)
    check('pagination keeps native shipment IDs, not fake GC IDs', await page.locator('tr[data-shipment]').evaluateAll(rows => rows.every(row => !row.dataset.shipment.startsWith('GC-'))))

    // A delayed old request must not paint Dubai over a subsequently selected China branch.
    await renderHub(page)
    await page.evaluate(() => window.__cargoMock.delayShipmentNext(260))
    await page.locator('[data-place="dubai"]').click()
    await page.waitForSelector('[data-branch-list]')
    await renderHub(page)
    await page.locator('[data-place="china"]').click()
    await page.waitForTimeout(340)
    text = await bodyText(page)
    check('stale delayed Dubai response cannot replace the selected China branch', text.includes('TRK-CHN-TRANSIT') && !text.includes('TRK-DXB-CANCEL') && !text.includes('MIX-DUBAI-LOAD'))

    // The native details callback must receive the actual native shipment id.
    await openBranch(page, 'dubai')
    await page.locator('tr[data-shipment="shipment-dubai-cancelled"]').click()
    await page.waitForTimeout(20)
    const opened = await page.evaluate(() => window.__cargoMock.calls.filter(call => call.type === 'shipment-open').map(call => call.id))
    check('native shipment row invokes shipmentOpen with its actual id', opened.includes('shipment-dubai-cancelled') && !opened.includes('GC-DXB-CANCEL'))
    check('browser fixture made no non-GET network request', requestMethods.every(method => method === 'GET'), requestMethods.join(','))
  } finally {
    await context.close()
  }
}

async function warehouseAndFailureChecks(browserName, browser) {
  console.log(`\nWarehouse/source resilience checks (${browserName})`)
  const { context, page } = await makePage(browser, 390)
  try {
    // China has shipped/arrived related records but no receiving load. This must not be described
    // as if there are no loads at all; it must explain that stock is receiving-only.
    await openWarehouse(page, 'china')
    let text = await bodyText(page)
    check('receiving-only China warehouse does not claim there are no loads', !text.includes('هیچ بارێکی بارکراو بۆ') && (text.includes('بارە نێردراو') || text.includes('گەیشتووەکان')), text.slice(0, 500))
    check('China warehouse receiving stock is empty while related shipment rows exist elsewhere', await page.locator('[data-item]').count() === 0 && (text.includes('بارە نێردراو') || text.includes('گەیشتووەکان')))

    // The warehouse CTA first routes through the shipments hub and then opens the correct unified
    // branch. Both source counts must remain observable after the route transition.
    await page.locator('[data-warehouse-shipments]').click()
    await page.waitForSelector('[data-branch-list]', { timeout: 4000 })
    await page.waitForTimeout(50)
    text = await bodyText(page)
    let counts = await sourceCounts(page)
    let calls = await callSnapshot(page)
    check('warehouse action opens the shipments hub before the correct China branch', calls.calls.some(call => call.type === 'staff-tab' && call.tab === 'shipments') && text.includes('TRK-CHN-TRANSIT') && !text.includes('TRK-DXB-CANCEL'))
    check('warehouse action opens a unified China branch with both source counts', counts.loads >= 2 && counts.shipments >= 1, JSON.stringify(counts))

    // Dubai mirrors the confirmed production shape more closely: a receiving row with zero
    // details, one arrived load with two details, and one closed load with no details. Stock is
    // receiving-only, so all three non-receiving records must remain discoverable in the linked
    // unified branch rather than being silently converted into a warehouse-empty success state.
    await openWarehouse(page, 'dubai')
    text = await bodyText(page)
    check('hard-false Dubai empty stock does not claim no loads exist', await page.locator('[data-item]').count() === 0 && !text.includes('هیچ بارێکی بارکراو بۆ') && (text.includes('بارە نێردراو') || text.includes('گەیشتووەکان')), text.slice(0, 500))
    await page.locator('[data-warehouse-shipments]').click()
    await page.waitForSelector('[data-branch-list]', { timeout: 4000 })
    await page.waitForTimeout(50)
    text = await bodyText(page)
    check('Dubai warehouse link reaches the correct unified branch', text.includes('DXB-SHIPPED-LOAD') && text.includes('DXB-ARRIVED-LOAD') && text.includes('DXB-CLOSED-LOAD') && text.includes('TRK-DXB-CANCEL'))
    check('Dubai linked branch visibly retains arrived, closed, and cancelled records', await page.locator('tr[data-load="load-dubai-arrived"]').count() === 1 && await page.locator('tr[data-load="load-dubai-closed"]').count() === 1 && await page.locator('tr[data-shipment="shipment-dubai-cancelled"]').count() === 1)

    // Independent source failure: native shipment failure leaves real cargo-load rows visible and
    // renders an alert rather than converting the result into a successful empty state.
    await page.evaluate(() => window.__cargoMock.failShipmentNext())
    await openBranch(page, 'dubai')
    text = await bodyText(page)
    check('shipment source failure is rendered as an alert', await page.locator('[role="alert"]').count() >= 1 && text.includes('mock shipmentData failure'))
    check('shipment source failure leaves the independent load dataset visible', await page.locator('tr[data-load]').count() >= 3 && !text.includes('هیچ بارێکی بارکراو بۆ'))

    // Malformed native response must similarly be an alert while load rows remain successful.
    await page.evaluate(() => window.__cargoMock.malformedShipmentNext())
    await openBranch(page, 'dubai')
    text = await bodyText(page)
    check('malformed shipment response is shown as an alert, not success-empty', await page.locator('[role="alert"]').count() >= 1 && (text.includes('تەواو نییە') || text.includes('وەڵامی')) && await page.locator('tr[data-load]').count() >= 3)

    // The converse failure proves native rows do not depend on the cargo-load source.
    await page.evaluate(() => window.__cargoMock.failLoadsNext())
    await openBranch(page, 'dubai')
    text = await bodyText(page)
    check('load source failure is rendered as an alert', await page.locator('[role="alert"]').count() >= 1 && text.includes('mock loads failure'))
    check('load source failure leaves the independent native shipment dataset visible', await page.locator('tr[data-shipment]').count() >= 4 && !text.includes('هیچ بارێکی بارکراو بۆ'))

    // A malformed cargo-load response is an error, not a valid empty result. Native rows must
    // remain visible because the two sources are independently settled.
    await page.evaluate(() => window.__cargoMock.malformedLoadsNext())
    await openBranch(page, 'dubai')
    text = await bodyText(page)
    check('malformed cargo-load response is shown as an alert', await page.locator('[role="alert"]').count() >= 1 && (text.includes('تەواو نییە') || text.includes('وەڵامی')))
    check('malformed cargo-load response leaves native shipment rows visible', await page.locator('tr[data-shipment]').count() >= 4 && await page.locator('tr[data-load]').count() === 0)

    const snapshot = await callSnapshot(page)
    check('cargo fixture performed no POST or write operation', snapshot.writes === 0 && snapshot.apiCalls.every(call => call.view === 'loads' || call.view === 'load'))
  } finally {
    await context.close()
  }
}

async function responsiveChecks(browserName, browser) {
  console.log(`\nResponsive checks (${browserName})`)
  for (const width of [320, 390, 768]) {
    const { context, page } = await makePage(browser, width)
    try {
      await openBranch(page, 'dubai')
      await page.waitForTimeout(40)
      const dimensions = await page.evaluate(() => ({ inner: window.innerWidth, doc: document.documentElement.scrollWidth, body: document.body.scrollWidth }))
      check(`${browserName} ${width}px unified branch has no page-level horizontal overflow`, dimensions.doc <= dimensions.inner + 2 && dimensions.body <= dimensions.inner + 2, JSON.stringify(dimensions))
    } finally {
      await context.close()
    }
  }
}

const engines = [['chromium', chromium], ['webkit', webkit]]
for (const [name, launcher] of engines) {
  const browser = await launcher.launch()
  try {
    await unifiedSourceChecks(name, browser)
    await warehouseAndFailureChecks(name, browser)
    await responsiveChecks(name, browser)
  } finally {
    await browser.close()
  }
}

console.log(`\nCargo source regression checks: ${checks - failures} passed, ${failures} failed (total ${checks}).`)
if (failures) process.exit(1)
console.log('All cargo source regression checks passed.')
