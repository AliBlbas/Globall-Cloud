#!/usr/bin/env node
// Browser test of the origin continuous scan: one customer's many parcels received with the
// camera kept open (Staff Console → load → receive → 📦 many parcels).
// Chromium's MJPEG camera and WebKit's canvas stream play the same JsBarcode labels. Each has
// the parcel barcode and a shop "Client Order No." barcode, like the J&T labels in Dubai. The
// Supabase backend is mocked (tests/harness/mock-supabase.mjs); nothing reaches production.
// Usage: npm run build && node tests/cargo-bulk-scan.browser.mjs [desktop|phone]
//        Set GC_BROWSER_ENGINE=webkit to exercise the WebKit stream.
//        (PLAYWRIGHT_PACKAGE=/path/to/node_modules/playwright if playwright is not installed)
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cargoLoadsMock, installMocks, seedSession } from './harness/mock-supabase.mjs'
import { openLoad, setSiteLanguage } from './harness/staff-page.mjs'

const require = createRequire(import.meta.url)
const { chromium, webkit } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright')
const useWebKit = process.env.GC_BROWSER_ENGINE === 'webkit'
const slides = []
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const VIEW = process.argv[2] === 'phone' ? 'phone' : 'desktop'
if (!fs.existsSync(join(ROOT, 'public', 'gc-cargo-ops-20261212.js'))) throw new Error('Run npm run build first: the preview server serves ./public')

let failures = 0
const ok = (label, passed, detail = '') => {
  if (passed) console.log(`  ✓ ${label}`)
  else { failures++; console.error(`FAIL ${label}${detail ? ' ' + detail : ''}`) }
}

// ---- the fake camera: 6 parcel labels, then a view of only the shop's order barcode; it loops ----
const LABELS = ['JTE900000000001', 'JTE900000000002', 'JTE111222333', 'JTE300000000777', 'JTE300000000500', 'JTE900000000003', '@order']
const ORDER_NO = 'C2612000000001'
const tmp = fs.mkdtempSync(join(os.tmpdir(), 'gc-bulk-scan-'))
const CAM = join(tmp, 'camera.mjpeg')
{
  const browser = useWebKit ? await webkit.launch() : await chromium.launch({executablePath:process.env.CHROMIUM_PATH})
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  await page.setContent('<html><body style="margin:0;width:1280px;height:720px;background:#8f9aa3;display:grid;place-items:center;font-family:Arial"><div id="l"></div></body></html>')
  await page.addScriptTag({ path: join(ROOT, 'vendor', 'JsBarcode-3.11.6.all.min.js') })
  const frame = async (code) => {
    await page.evaluate(({ code, order }) => {
      const l = document.getElementById('l')
      if (!code) { l.innerHTML = ''; l.style.cssText = ''; return }
      if (code === '@order') {
        // The camera pointed at the lower part of a label: only the shop's order barcode is in view.
        l.style.cssText = 'background:#fff;width:860px;padding:24px 26px;border-radius:6px;transform:rotate(1deg)'
        l.innerHTML = '<div style="display:flex;gap:30px;align-items:center"><div style="font-size:24px">Client Order No.</div><svg id="order"></svg></div>'
        window.JsBarcode('#order', order, { format: 'CODE128', width: 3, height: 140, fontSize: 24, margin: 4 })
        return
      }
      l.style.cssText = 'background:#fff;width:860px;padding:18px 26px;border-radius:6px;transform:rotate(-1.5deg)'
      l.innerHTML = '<div style="display:flex;justify-content:space-between;font-weight:900;font-size:30px"><span>J&amp;T EXPRESS</span><span>STANDARD</span></div>'
        + '<div style="font-size:44px;font-weight:900;text-align:center;margin:6px 0">DXB-HUB-01</div>'
        + '<div style="font-size:20px;margin-bottom:6px">Consignee: GC-1005 TEST</div>'
        + '<svg id="main"></svg><div style="display:flex;gap:30px;align-items:center;margin-top:6px"><div style="font-size:16px">Client Order No.</div><svg id="order"></svg></div>'
      window.JsBarcode('#main', code, { format: 'CODE128', width: 2.6, height: 150, fontSize: 26, margin: 6 })
      window.JsBarcode('#order', order, { format: 'CODE128', width: 1.6, height: 60, fontSize: 14, margin: 2 })
    }, { code, order: ORDER_NO })
    return page.screenshot({ type: 'jpeg', quality: 80 })
  }
  const blank = await frame(null)
  const parts = []
  for (const code of LABELS) {
    const f = await frame(code)
    if (useWebKit) { slides.push(f.toString('base64')); continue }
    for (let i = 0; i < 45; i++) parts.push(f)      // 1.5 s at 30 fps
    for (let i = 0; i < 15; i++) parts.push(blank)  // 0.5 s while the next bag comes
  }
  if (!useWebKit) fs.writeFileSync(CAM, Buffer.concat(parts))
  await browser.close()
}

// ---- the preview server ----
const port = await new Promise((resolve) => { const s = net.createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => resolve(p)) }) })
const server = spawn(process.execPath, [join(ROOT, 'tests/harness/dev-server.mjs'), String(port)], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'] })
await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('preview server did not start')), 15000)
  server.stdout.on('data', (d) => { if (String(d).includes('localhost')) { clearTimeout(t); resolve() } })
  server.on('exit', (c) => { clearTimeout(t); reject(new Error('preview server exited ' + c)) })
})
const LOCAL = `http://localhost:${port}`
// Production CSP upgrades subresources to HTTPS. Keep it intact on WebKit
// using an isolated, routed HTTPS origin for the local build.
const BASE = useWebKit ? 'https://staff-camera.test' : LOCAL

// ---- the mocked cargo-loads receive and summary ----
const CARGO_L1 = '7a1f0000-0000-4000-8000-000000000054', CARGO_L0 = '7a1f0000-0000-4000-8000-000000000053'
const ITEM_A = '7a1f0000-0000-4000-8000-00000000a005', ITEM_B = '7a1f0000-0000-4000-8000-00000000b031'
const load54 = { id: CARGO_L1, load_code: '54', status: 'receiving', origin: 'dubai', mode: 'land', billing_unit: 'kg', carrier_name: 'DARGUL' }
const custA = { id: 'c0000000-0000-4000-8000-000000001000', gc_code: 'GC-1005', name: 'شیلان ئەحمەد', whatsapp_phone: '+9647500000000', has_account: true, is_active: true }
const custB = { id: 'c0000000-0000-4000-8000-000000001031', gc_code: 'GC-1031', name: 'دلنیا کەریم', whatsapp_phone: null, has_account: false, is_active: true }
const posts = []        // every parcel the page sent
const summaries = []    // every receive_summary that was answered
const summaryCalls = [] // every receive_summary the page sent, answered or not
const failFor = new Map([[ITEM_B, 1]])  // line id → summaries refused with 503 before one is answered
const lines = new Map([[ITEM_A, { pieces: 12, boxes: 2 }], [ITEM_B, { pieces: 0, boxes: 0 }]])
let lostOnce = false, lost888 = false, failed600 = false
// The scan (session) that received each parcel, as the server keeps it: a parcel sent again after a
// lost answer is "received in this scan"; one received in an earlier scan is not.
const receivedIn = new Map([['JTE300000000600', 'aaaaaaaa-0000-4000-8000-000000000001']])
let summaryGate = null   // while set, summaries wait for it (the finish is still sending them)
let load54Gets = 0, slowLoad54 = 0   // load 54's page asked for, and how long its answer takes (ms)
const field = (body, name) => { const m = body.match(new RegExp('name="' + name + '"\\r\\n\\r\\n([^\\r]*)\\r\\n')); return m ? m[1] : null }

const browser = useWebKit ? await webkit.launch() : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-video-capture=' + CAM] })
try {
  const context = await browser.newContext(VIEW === 'phone'
    ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
    : { viewport: { width: 1366, height: 900 } })
  await context.routeWebSocket('**/*',()=>{})
  await context.route('**/*',async route=>{
    const request = route.request()
    const url = new URL(request.url())
    if (url.protocol === 'blob:') return route.continue()
    if (request.method() !== 'GET' || url.origin !== BASE) return route.abort()
    if (!useWebKit) return route.continue()
    const response = await fetch(LOCAL+url.pathname+url.search,{redirect:'manual'})
    const headers = Object.fromEntries(response.headers)
    for (const h of ['connection','transfer-encoding','keep-alive']) delete headers[h]
    return route.fulfill({status:response.status,headers,body:Buffer.from(await response.arrayBuffer())})
  })
  if (!useWebKit) await context.grantPermissions(['camera'], { origin: BASE })
  else await context.addInitScript(frames=>{
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{
      async getUserMedia(){
        const images = await Promise.all(frames.map(async data=>{
          const label = new Image()
          label.src = 'data:image/jpeg;base64,'+data
          await label.decode()
          return label
        }))
        const sensor = document.createElement('canvas')
        sensor.width = 1280
        sensor.height = 720
        const g = sensor.getContext('2d')
        const stream = sensor.captureStream(15)
        const track = stream.getVideoTracks()[0]
        const start = performance.now()
        let pixel = 0
        const timer = setInterval(()=>{
          if (track.readyState === 'ended') { clearInterval(timer); return }
          const ms = performance.now()-start
          if (ms % 2000 < 1500) g.drawImage(images[Math.floor(ms/2000) % images.length],0,0)
          else { g.fillStyle='#8f9aa3'; g.fillRect(0,0,1280,720) }
          // A changing pixel gives WebKit fresh frames even on a static label.
          g.fillStyle = ++pixel%2 ? '#8f9aa3' : '#8f9aa4'
          g.fillRect(0,0,2,2)
        },80)
        return stream
      },
    }})
  },slides)
  await seedSession(context, 'staff')
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
  // The realtime socket is not mocked and has no server here: not part of this test.
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|realtime\/v1\/websocket/.test(m.text())) errors.push('console: ' + m.text()) })
  page.on('dialog', (d) => d.accept())
  await installMocks(page, { role: 'staff' })
  await page.route('**/functions/v1/cargo-loads**', async (route) => {
    const req = route.request()
    const reply = (status, body) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })
    if (req.method() === 'GET') {
      const url = new URL(req.url()), view = url.searchParams.get('view')
      if (view === 'item' && url.searchParams.get('id')===ITEM_A && url.searchParams.get('photo_map')==='1') {
        const trackings = ['JTE900000009999',...summaries.find(s=>s.item_id===ITEM_A).trackings]
        return reply(200,{ok:true, customer:custA, load:load54,
          item:{ id:ITEM_A, load_id:CARGO_L1, gc_code:custA.gc_code, customer_label:custA.name, item_type:'SHEIN',
            updated_at:'revision', directory_customer_id:custA.id, dubai_photo_count:trackings.length, erbil_photo_count:0 },
          dubai_photos:trackings.map(t=>'https://fixture.invalid/bulk/'+t), erbil_photos:[],
          photo_map:{origin:trackings.map((tracking,index)=>({index,tracking,booked:true})),erbil:[]}})
      }
      if (view === 'customer') {
        const c = { 'GC-1005': custA, 'GC-1031': custB }[String(url.searchParams.get('code') || '').trim().toUpperCase()]
        return c ? reply(200, { ok: true, customer: c }) : reply(404, { error: 'Customer not found' })
      }
      // Load 54 is still receiving goods; the harness only has the arrived load 53's page.
      if (view === 'load' && url.searchParams.get('id') === CARGO_L1) {
        load54Gets++
        if (slowLoad54) await new Promise((r) => setTimeout(r, slowLoad54))
        const r = cargoLoadsMock(url, req)
        return reply(200, { ...r, load: { ...r.load, ...load54, shipped_at: null, arrived_at: null }, items: r.items.map((i) => ({ ...i, load_id: CARGO_L1, erbil_arrived_at: null, delivered_at: null, delivery_driver: null })) })
      }
      return route.fallback()
    }
    if (req.method() !== 'POST') return route.fallback()
    if ((req.headers()['content-type'] || '').startsWith('application/json')) {
      const posted = req.postDataJSON() || {}
      if (!['review_receive','receive_summary'].includes(posted.action)) return route.fallback()
      if (posted.action==='receive_summary') {
        summaryCalls.push(posted.data)
        if (summaryGate) await summaryGate
        const left = failFor.get(posted.data.item_id) || 0
        if (left) { failFor.set(posted.data.item_id, left - 1); return reply(503, { error: 'Service temporarily unavailable' }) }
        summaries.push(posted.data)
      }
      const id = posted.data.item_id, n = new Set(posted.data.trackings).size
      const c = id === ITEM_B ? custB : custA, it = lines.get(id) || { pieces: 0, boxes: 0 }
      const total = [it.boxes && it.boxes+' کارتۆن',it.pieces && it.pieces+' دانە'].filter(Boolean).join(' · ')
      const photo_trackings = posted.data.trackings.filter(code=>posts.findLast(p=>p.code===code && p.session===posted.data.session)?.hasPhoto)
      return reply(200, { ok: true, review_key:'e'.repeat(64), photo_trackings, parcels: n, prealerts_waiting: id === ITEM_A ? 2 : 0, notification: c.has_account ? { linked: true, queued: true } : { linked: false, queued: false },
        whatsapp_text: `Globall Cloud | ${c.gc_code} · ${c.name}\n✅ ${n} پارسێلت لە دوبەی وەرگیران · بار ⁦54⁩\nجۆر: ⁦SHEIN⁩\nکۆی ئەم جۆرە لەم بارەدا · ${total}`,
        item: { id, load_id: CARGO_L1, gc_code: c.gc_code, customer_label: c.name, item_type: 'SHEIN', updated_at:'revision', directory_customer_id:c.id, boxes: it.boxes, pieces: it.pieces }, load: load54, customer: c })
    }
    const body = req.postData() || ''
    const code = field(body, 'tracking_number'), gc = field(body, 'gc_code')
    const rec = { code, gc, force: field(body, 'prealert_ok') === '1', session: field(body, 'session'), bulk: field(body, 'bulk'), boxes: field(body, 'boxes'), pieces: field(body, 'pieces'), method: field(body, 'read_method'), carrier: field(body, 'carrier'), type: field(body, 'item_type') }
    rec.hasPhoto = body.includes('name="photos"') && body.includes('filename="label.jpg"')
    posts.push(rec)
    if (code === 'JTE900000000099') { rec.status = 409; return reply(409, { error: 'This load is no longer receiving goods. Open a new load.', code: 'load_not_receiving' }) }
    if (code === 'JTE111222333') { rec.status = 409; return reply(409, { error: 'This parcel was already received.', code: 'duplicate_parcel', parcel: { tracking_number: code, load_id: CARGO_L0, load_code: '53', gc_code: 'GC-1005', customer_label: 'شیلان ئەحمەد', item_id: '7a1f0000-0000-4000-8000-000000000100', received_on: '2026-12-02', this_scan: false } }) }
    if (code === 'JTE300000000777' && !rec.force && gc !== 'GC-1031') { rec.status = 409; return reply(409, { error: 'This parcel was registered in advance for another customer.', code: 'prealert_other_customer', tracking_number: code, owner: { gc_code: 'GC-1031', name: 'دلنیا کەریم' } }) }
    // The first try is saved but its answer is lost (503); the camera reads the label again and the
    // server then says "received before" for this same customer and load.
    if (code === 'JTE300000000500' && !lostOnce) { lostOnce = true; receivedIn.set(code, rec.session); lines.get(ITEM_A).pieces += 1; rec.status = 503; return reply(503, { error: 'Service temporarily unavailable' }) }
    if (code === 'JTE300000000500') { rec.status = 409; return reply(409, { error: 'This parcel was already received.', code: 'duplicate_parcel', parcel: { tracking_number: code, load_id: CARGO_L1, load_code: '54', gc_code: 'GC-1005', customer_label: 'شیلان ئەحمەد', item_id: ITEM_A, received_on: '2026-12-14', this_scan: receivedIn.get(code) === rec.session } }) }
    // Received for this customer on this load in an earlier scan. This time the first try fails before
    // it reaches the server; read again, the server says it was not received in this scan.
    if (code === 'JTE300000000600' && !failed600) { failed600 = true; rec.status = 503; return reply(503, { error: 'Service temporarily unavailable' }) }
    if (code === 'JTE300000000600') { rec.status = 409; return reply(409, { error: 'This parcel was already received.', code: 'duplicate_parcel', parcel: { tracking_number: code, load_id: CARGO_L1, load_code: '54', gc_code: 'GC-1005', customer_label: 'شیلان ئەحمەد', item_id: ITEM_A, received_on: '2026-12-12', this_scan: receivedIn.get(code) === rec.session } }) }
    // Registered in advance for GC-1031 and left waiting for a decision when the scan is finished.
    if (code === 'JTE300000000999' && !rec.force && gc !== 'GC-1031') { rec.status = 409; return reply(409, { error: 'This parcel was registered in advance for another customer.', code: 'prealert_other_customer', tracking_number: code, owner: { gc_code: 'GC-1031', name: 'دلنیا کەریم' } }) }
    // Registered in advance for GC-1031: given to that customer, the first answer is lost; read
    // again, it must still go to GC-1031 (not back to the scan's customer, which holds it again).
    if (code === 'JTE300000000888' && !rec.force && gc !== 'GC-1031') { rec.status = 409; return reply(409, { error: 'This parcel was registered in advance for another customer.', code: 'prealert_other_customer', tracking_number: code, owner: { gc_code: 'GC-1031', name: 'دلنیا کەریم' } }) }
    if (code === 'JTE300000000888' && !lost888) { lost888 = true; receivedIn.set(code, rec.session); lines.get(ITEM_B).pieces += 1; rec.status = 503; return reply(503, { error: 'Service temporarily unavailable' }) }
    if (code === 'JTE300000000888') { rec.status = 409; return reply(409, { error: 'This parcel was already received.', code: 'duplicate_parcel', parcel: { tracking_number: code, load_id: CARGO_L1, load_code: '54', gc_code: 'GC-1031', customer_label: 'دلنیا کەریم', item_id: ITEM_B, received_on: '2026-12-14', this_scan: receivedIn.get(code) === rec.session } }) }
    rec.status = 200
    receivedIn.set(code, rec.session)
    const id = gc === 'GC-1031' ? ITEM_B : ITEM_A, it = lines.get(id), c = id === ITEM_B ? custB : custA
    it.pieces += Number(rec.pieces || 0); it.boxes += Number(rec.boxes || 0)
    return reply(200, { ok: true, item: { id, load_id: CARGO_L1, gc_code: c.gc_code, customer_label: c.name, item_type: rec.type, boxes: it.boxes, pieces: it.pieces }, load: load54, customer: c,
      notification: { linked: c.has_account, queued: false, deferred: true }, prealert: code === 'JTE900000000002' ? { matched: true, id: 'p1' } : null, stickers: [], whatsapp_text: 'x' })
  })
  const count = async () => Number(await page.locator('#glModal [data-count]').textContent())
  const customerText = () => page.locator('#glModal [data-customer]').innerText()
  const seen = (selector, timeout) => page.waitForSelector(selector, { timeout }).then(() => true, () => false)
  const until = async (fn, ms) => { const end = Date.now() + ms; while (!fn() && Date.now() < end) await page.waitForTimeout(100); return fn() }
  // A hardware barcode scanner types the number and Enter.
  const scan = async (code) => { await page.locator('#gcbCode').focus(); await page.keyboard.type(code); await page.keyboard.press('Enter') }

  console.log(`Continuous parcel scan (${VIEW})`)
  await page.goto(BASE + '/staff-os-v5.html?tab=loads', { waitUntil: 'domcontentloaded' })
  await page.waitForSelector('[data-receive]', { timeout: 20000 })
  await page.locator('[data-receive]').first().click()
  await page.locator('#glGc').fill('GC-1005')
  await page.waitForSelector('.gl-customer b')
  const bulkBtn = page.locator('#glModal [data-bulk-scan]')
  ok('the receive form offers the many-parcels scan', await bulkBtn.isVisible())
  await bulkBtn.click()
  await page.waitForSelector('#glModal [data-gcb] #gcbCode')
  await page.waitForFunction(() => !document.querySelector('#gcbCode').disabled, null, { timeout: 5000 })
  ok('the customer is carried over from the receive form', await page.locator('#gcbGc').inputValue() === 'GC-1005' && (await customerText()).includes('GC-1005'))
  ok('each parcel counts as 1 piece by default', await page.locator('input[name="gcbUnit"][value="piece"]').isChecked())
  await page.waitForTimeout(200)   // longer than the dialog's own delayed focus of its first field
  { const focused = await page.evaluate(() => { const a = document.activeElement; return a?.id === 'gcbCode' ? 'parcel field' : a?.matches?.('[data-live]') ? 'camera button' : (a?.id || a?.tagName) })
    ok('the scan opens ready: the parcel field on a computer (barcode scanner), the camera button on a phone', focused === (VIEW === 'phone' ? 'camera button' : 'parcel field'), focused) }

  // A changed code drops the customer at once: nothing is scanned for the old one while the new one is looked up.
  ok('changing the customer code stops scanning for the old customer at once', await page.evaluate(() => {
    const gc = document.querySelector('#gcbGc')
    gc.value = 'GC-1031'
    gc.dispatchEvent(new Event('input', { bubbles: true }))
    return document.querySelector('#gcbCode').disabled && !document.querySelector('#glModal [data-customer]').textContent.includes('GC-1005')
  }))
  await page.waitForFunction(() => !document.querySelector('#gcbCode').disabled && document.querySelector('#glModal [data-customer]').textContent.includes('GC-1031'), null, { timeout: 5000 })
  await page.locator('#gcbGc').fill('GC-1005')
  await page.waitForFunction(() => !document.querySelector('#gcbCode').disabled && document.querySelector('#glModal [data-customer]').textContent.includes('GC-1005'), null, { timeout: 5000 })
  ok('the new code is looked up before scanning opens again', !(await customerText()).includes('GC-1031'))

  await scan('JTE900000000009')
  await page.waitForFunction(() => document.querySelector('#glModal [data-count]')?.textContent === '1', null, { timeout: 5000 })
  ok('a scanner number is received as 1 piece for the customer, in bulk', posts.some((p) => p.code === 'JTE900000000009' && p.method === 'barcode' && p.bulk === '1' && p.pieces === '1' && p.boxes === '0' && p.gc === 'GC-1005'))
  ok('customer and goods type are locked after the first parcel', await page.locator('#gcbGc').isDisabled() && await page.locator('#gcbType').isDisabled())
  await scan('M2612000000001')
  await page.waitForTimeout(300)
  ok('a shop order number from the scanner is not sent', !posts.some((p) => p.code === 'M2612000000001'))

  // The camera stays open while the labels pass; the video loops, so every label is seen again.
  await page.locator('#glModal [data-live]').click()
  await page.waitForSelector('.gc-lr-live video', { timeout: 10000 })
  const warning = page.locator('.gc-lr-review[open]')
  await warning.waitFor({ timeout: 35000 })
  const warningText = await warning.innerText()
  ok('a server conflict pauses the live camera and names both customers', await warning.getAttribute('data-reason') === 'prealert'
    && warningText.includes('GC-1031') && warningText.includes('GC-1005') && warningText.includes('JTE300000000777'), warningText)
  ok('a pre-alert override explains why the protected image cannot follow it',warningText.includes('وێنەکە زیاد ناکرێت'))
  await warning.locator('[data-decision="skip"]').click()
  await page.waitForFunction(() => {
    const s = document.querySelector('#glModal [data-stats]')?.textContent || ''
    return /پێشتر وەرگیراوە/.test(s) && /چاوەڕێی بڕیار/.test(s) && Number(document.querySelector('#glModal [data-count]')?.textContent) >= 5 && /بارکۆدی تر/.test(s)
  }, null, { timeout: 60000 })
  await page.waitForTimeout(4000)
  const n = (c) => posts.filter((p) => p.code === c).length
  ok('each new parcel is sent once although the camera sees it again', n('JTE900000000001') === 1 && n('JTE900000000002') === 1 && n('JTE900000000003') === 1)
  ok('a saved live-camera parcel carries a JPEG of its own frame',
    ['JTE900000000001','JTE900000000002','JTE900000000003'].every(code=>posts.some(p=>p.code===code && p.hasPhoto)))
  ok('the Client Order No. barcode is never sent', n(ORDER_NO) === 0)
  ok('a parcel received before is sent once', n('JTE111222333') === 1)
  ok('a parcel registered for another customer is sent once, then held', n('JTE300000000777') === 1)
  ok('a parcel whose answer was lost is read again and counted once', posts.filter((p) => p.code === 'JTE300000000500').map((p) => p.status).join() === '503,409')
  ok('every parcel carries the same scan session', posts.every((p) => p.session === posts[0].session && /^[0-9a-f-]{36}$/.test(p.session)))
  ok('the carrier is sent with each courier number', posts.filter((p) => p.code?.startsWith('JTE')).every((p) => p.carrier === 'J&T'))
  const latestPreview=page.locator('.gc-lr-live [data-snapshot]')
  await latestPreview.waitFor({timeout:5000})
  const lastNumber=await latestPreview.getAttribute('data-snapshot')
  ok('an immediate preview shows the real capture with its own tracking number',
    await latestPreview.locator('bdi').textContent()===lastNumber && await latestPreview.locator('img').evaluate(img=>img.naturalWidth>200))
  if(process.env.TEST_ARTIFACTS)await page.screenshot({path:join(process.env.TEST_ARTIFACTS,'bulk-live.png')})
  await latestPreview.click()
  const photoView=page.locator('dialog.gcp-capture-dialog')
  await photoView.waitFor()
  ok('the operator can inspect the same exposure while paused',await photoView.locator('bdi').innerText()===lastNumber)
  if(process.env.TEST_ARTIFACTS)await page.screenshot({path:join(process.env.TEST_ARTIFACTS,'bulk-enlarged.png')})
  await photoView.locator('button').click()
  await page.locator('.gc-lr-live .gc-lr-done').click()
  await page.waitForSelector('.gc-lr-live', { state: 'detached', timeout: 5000 })
  ok('recent photos stay visible after camera close without retaining an unbounded gallery',
    await page.locator('[data-snapshots] [data-snapshot]').count()===3 && await page.locator('[data-image-count]').isVisible())
  ok('the counter shows 5 parcels', await count() === 5, String(await count()))
  ok('the held parcel waits for a decision', await page.locator('#glModal .gcb-held [data-held-owner="JTE300000000777"]').isVisible())
  await page.locator('#glModal details[data-list="dup"] summary').click()
  await page.locator('#glModal details[data-list="skipped"] summary').click()
  const dupText = await page.locator('#glModal details[data-list="dup"]').innerText()
  ok('the received-before list shows only the parcel from another load', dupText.includes('JTE111222333') && !dupText.includes('JTE300000000500'))
  ok('the skipped list shows the order barcode, which can still be added by hand', (await page.locator('#glModal details[data-list="skipped"]').innerText()).includes(ORDER_NO) && await page.locator(`#glModal [data-skip-add="${ORDER_NO}"]`).count() === 1)

  // The held parcel goes to the customer it was registered for.
  await page.locator('#glModal [data-held-owner="JTE300000000777"]').click()
  await page.waitForFunction(() => document.querySelector('#glModal [data-count]')?.textContent === '6', null, { timeout: 5000 })
  const last = posts[posts.length - 1]
  ok('the held parcel is received for GC-1031 without overriding', last.code === 'JTE300000000777' && last.gc === 'GC-1031' && !last.force)

  // Another one goes to its owner but the answer is lost; read again, it still goes to that owner.
  await scan('JTE300000000888')
  await page.waitForSelector('#glModal [data-held-owner="JTE300000000888"]', { timeout: 5000 })
  await page.locator('#glModal [data-held-owner="JTE300000000888"]').click()
  // If the original retry timer expires on this exact frame, it may
  // already have recovered the lost reply. The sequence below is identical.
  await page.waitForFunction(() => document.querySelector('#glModal [data-queue] [data-retry]') ||
    document.querySelector('#glModal [data-count]')?.textContent === '7', null, {timeout:10000})
  await scan('JTE300000000888')
  ok('a parcel given to its owner is read again for that owner after a lost answer, and counted once',
    await seen('#glModal [data-count]:text-is("7")', 5000) && posts.filter((p) => p.code === 'JTE300000000888').map((p) => p.status + ':' + p.gc).join() === '409:GC-1005,503:GC-1031,409:GC-1031',
    posts.filter((p) => p.code === 'JTE300000000888').map((p) => p.status + ':' + p.gc).join())
  ok('nothing is left to send again', !(await page.locator('#glModal [data-queue] [data-retry]').isVisible()))

  // Received for this customer in an earlier scan; the first try fails before reaching the server.
  // Read again, the server says it was not received in this scan: listed as received before, not counted.
  await scan('JTE300000000600')
  await page.waitForFunction(() => document.querySelector('#glModal [data-queue] [data-retry]') ||
    document.querySelector('#glModal details[data-list="dup"]')?.textContent.includes('JTE300000000600'), null, {timeout:10000})
  await scan('JTE300000000600')
  await page.waitForFunction(() => /JTE300000000600/.test(document.querySelector('#glModal details[data-list="dup"]')?.textContent || ''), null, { timeout: 5000 }).catch(() => {})
  ok('a parcel received in an earlier scan is not counted as one of this scan after a failed first try',
    await count() === 7 && posts.filter((p) => p.code === 'JTE300000000600').map((p) => p.status).join() === '503,409'
    && (await page.locator('#glModal details[data-list="dup"]').innerText()).includes('JTE300000000600'), String(await count()))

  // One parcel is left waiting for a decision when the scan is finished.
  await scan('JTE300000000999')
  await page.waitForSelector('#glModal [data-held-mine="JTE300000000999"]', { timeout: 5000 })

  // Finish: one summary for each customer line; one that did not go out is sent again.
  let release
  summaryGate = new Promise((r) => { release = r })
  await page.locator('#glModal [data-finish]').click()
  const finishReview = page.locator('dialog[data-reason="finish"]')
  await finishReview.waitFor()
  ok('unresolved parcels default to going back, with the count visible',
    await finishReview.locator('bdi').innerText() === '1' &&
    await finishReview.locator('[data-decision="skip"]').evaluate(el => document.activeElement === el))
  await finishReview.locator('[data-decision="skip"]').click()
  await finishReview.waitFor({state:'detached'})
  ok('returning preserves the held parcel and sends no summary',
    summaryCalls.length === 0 && await page.locator('#glModal [data-held-mine="JTE300000000999"]').count() === 1)
  await page.locator('#glModal [data-finish]').click()
  await finishReview.locator('[data-decision="accept"]').click()
  await page.locator('[data-confirm-review]:enabled').waitFor({timeout:10000})
  ok('each recipient is shown before any approval', !summaryCalls.length && await page.locator('[data-review-line]').count()===2)
  await page.locator('[data-confirm-review]').click()
  await until(() => summaryCalls.length === 1, 5000)
  // The summaries are on their way: a parcel added now would never be in them.
  const heldBtn = page.locator('#glModal [data-held-mine="JTE300000000999"]')
  ok('while the summaries are sent, the held parcel cannot be added', await heldBtn.isDisabled(), String(await heldBtn.isDisabled()))
  await page.evaluate(() => { const b = document.querySelector('#glModal [data-held-mine="JTE300000000999"]'); b.disabled = false; b.click() })
  await page.waitForTimeout(500)
  ok('even pressed, nothing is sent after the scan is finished', posts.filter((p) => p.code === 'JTE300000000999').length === 1 && await count() === 7,
    posts.filter((p) => p.code === 'JTE300000000999').map((p) => p.status + ':' + p.force).join())
  release(); summaryGate = null
  await page.locator('[data-review-issue]').waitFor({timeout:10000})
  ok('one failure offers a fresh review of only the outstanding line', await page.locator('[data-review-reload]').isVisible()
    && await page.locator('[data-review-line]').count()===1 && summaryCalls.length===2)
  await page.locator('[data-review-reload]').click()
  await page.locator('[data-confirm-review]:enabled').click()
  await page.waitForFunction(() => document.querySelectorAll('#glModal [data-summary] .gcb-done').length === 2, null, { timeout: 10000 })
  const sA = summaries.find((s) => s.item_id === ITEM_A), sB = summaries.find((s) => s.item_id === ITEM_B)
  ok('sent again, each line has one answered summary', summaries.length === 2 && summaryCalls.length === 3 && await page.locator('#glModal [data-resend]').count() === 0, `${summaries.length}/${summaryCalls.length}`)
  ok('the GC-1005 summary lists exactly its 5 parcels', sA?.trackings.length === 5 && ['JTE900000000009', 'JTE900000000001', 'JTE900000000002', 'JTE300000000500', 'JTE900000000003'].every((c) => sA.trackings.includes(c)))
  ok('the GC-1031 summary lists its 2 parcels, the same when sent again', sB?.trackings.join() === 'JTE300000000777,JTE300000000888'
    && summaryCalls.filter((s) => s.item_id === ITEM_B).every((s) => s.trackings.join() === sB.trackings.join()))
  ok('the summaries use the scan session', summaryCalls.every((s) => s.session === posts[0].session))
  ok('a reassignment cannot carry an earlier customer photo',posts.filter(p=>p.gc==='GC-1031'||p.force).every(p=>!p.hasPhoto))
  const summaryText = await page.locator('#glModal [data-summary]').innerText()
  ok('a pieces-only summary never reports zero cartons', summaryText.includes('کۆی ئەم جۆرە لەم بارەدا') && !/\b0\s+کارتۆن/.test(summaryText))
  ok('the summary shows 5 and 2 parcels in English digits', summaryText.includes('5 پارسێل تۆمارکرا') && summaryText.includes('2 پارسێل تۆمارکرا') && !/[٠-٩]/.test(summaryText))
  ok('each customer has a WhatsApp button', await page.locator('#glModal [data-summary] [data-share]').count() === 2)
  // Select this scan only, even though the server also returns earlier photos
  // for the same customer. The device share is mocked and cannot send anything.
  await page.evaluate(async () => {
    const c=document.createElement('canvas'), g=c.getContext('2d')
    g.fillRect(10,10,16,42)
    const blob=await new Promise(done=>c.toBlob(done,'image/png'))
    const old=window.fetch.bind(window)
    window.fetch=async (input,...rest)=>String(input).startsWith('https://fixture.invalid/bulk/') ?
      new Response(blob,{status:200}) : old(input,...rest)
    Object.defineProperty(navigator,'canShare',{configurable:true,value:({files})=>Boolean(files.length)})
    Object.defineProperty(navigator,'share',{configurable:true,value:async({files,text})=>{
      window.bulkImageShare={names:files.map(f=>f.name),text}
    }})
  })
  await page.locator('#glModal [data-summary] [data-share="'+ITEM_A+'"]').click()
  await page.locator('#glModal [data-files]').click({timeout:12000})
  const sent = await page.evaluate(()=>window.bulkImageShare)
  const photographed = sA.trackings.filter(c=>posts.some(p=>p.code===c && p.hasPhoto))
  ok('customer share contains every accepted image of this scan and its numbers only',
    photographed.length>=3 && sent.names.length===photographed.length &&
    photographed.every(code=>sent.names.some(f=>f.endsWith('-'+code+'.jpg'))) &&
    sA.trackings.every(code=>sent.text.includes(code)) && sB.trackings.every(code=>!sent.text.includes(code)))
  await page.locator('#glModal [data-photo-back]').click()
  for (const [lang, saved, noAccount] of [
    ['ar', 'تم حفظ الملخص في بوابة العميل', 'لا يوجد حساب في البوابة'],
    ['en', 'Summary saved in the customer portal', 'No portal account'],
    ['ckb', 'پوختەکە لە پۆرتاڵی کڕیار تۆمار کرا', 'هەژماری پۆرتاڵی نییە']
  ]) {
    await setSiteLanguage(page, lang)
    const notices = await page.locator('#glModal [data-summary] .gcb-done .muted').allInnerTexts()
    ok(`both portal statuses in the open summary switch to ${lang}`,
      notices.some(text => text.includes(saved)) && notices.some(text => text.includes(noAccount)))
  }
  ok('changing language never sends a second notification', summaryCalls.length === 3)

  // The next customer starts fresh with the same goods type.
  await page.locator('#glModal [data-again]').click()
  await page.waitForSelector('#glModal #gcbGc')
  ok('the next customer gets a fresh form with the same goods type', await page.locator('#gcbGc').inputValue() === '' && !(await page.locator('#gcbGc').isDisabled()) && await page.locator('#gcbType').inputValue() === 'SHEIN')

  // The first label's photo reads the parcel number but not the customer code: the parcel waits on
  // screen until the GC choice has been explicitly confirmed.
  await page.evaluate(() => { window.gcLabelReader.scan = async () => ({ gc: null, tracking: 'JTE300000000321', trackingMethod: 'barcode' }) })
  await page.locator('#glModal [data-label-photo]').click()
  await page.waitForSelector('#glModal [data-queue] [data-photo-add]', { timeout: 5000 })
  ok('a parcel number read from the label photo waits on screen until the customer is chosen',
    (await page.locator('#glModal [data-queue]').innerText()).includes('JTE300000000321') && await page.locator('#glModal [data-photo-add]').isDisabled()
    && !posts.some((p) => p.code === 'JTE300000000321'))
  // Closing a Dubai scan saves the review and never authorizes a notice, even on reconnect.
  await page.locator('#gcbGc').fill('GC-1005')
  await page.waitForFunction(() => !document.querySelector('#gcbCode').disabled, null, { timeout: 5000 })
  ok('once the code is typed, the waiting parcel can be received', await page.locator('#glModal [data-photo-add]').isEnabled())
  await page.locator('#glModal [data-photo-add]').click()
  await warning.waitFor({ timeout: 5000 })
  ok('the missing printed code requires explicit approval before receiving the photo', await warning.getAttribute('data-reason') === 'missing'
    && (await warning.innerText()).includes('GC-1005') && !posts.some(p => p.code === 'JTE300000000321'))
  await warning.locator('[data-decision="accept"]').click()
  await scan('JTE900000000077')
  await page.waitForFunction(() => document.querySelector('#glModal [data-count]')?.textContent === '2', null, { timeout: 5000 }).catch(() => {})
  { const two = posts.slice(-2)
    ok('the approved photo and the next scan are received once each for the typed customer',
      two.map((p) => p.code + ':' + p.gc + ':' + p.method).join() === 'JTE300000000321:GC-1005:barcode,JTE900000000077:GC-1005:barcode' && await count() === 2
      && !(await page.locator('#glModal [data-photo-add]').count()), posts.slice(-2).map((p) => p.code + ':' + p.gc).join()) }
  const before = summaries.length, calls = summaryCalls.length
  await page.locator('#glModal [data-close]').first().click()
  await page.evaluate(()=>dispatchEvent(new Event('online')))
  await page.waitForFunction(()=>Number(document.querySelector('[data-op=pending]')?.dataset.pendingCount)>=2)
  ok('closing and reconnecting did not send a summary',summaries.length===before && summaryCalls.length===calls)
  await page.evaluate(()=>window.gcScanJournal.show())
  await page.locator('[data-open-review]').first().click()
  await page.locator('[data-confirm-review]:enabled').click()
  await page.locator('[data-summary] .gcb-done').waitFor()
  ok('explicit approval resumes the exact two numbers',
    summaries.length===before+1 && summaryCalls.length===calls+1 && summaries.at(-1).trackings.join()==='JTE300000000321,JTE900000000077')
  ok('the new scan has its own session', summaries.at(-1).session !== posts[0].session)
  await page.locator('#glModal [data-close]').first().click()

  // The load is shipped by someone else during the scan: the parcel is kept to send again.
  await page.locator('[data-receive]').first().click()
  await page.locator('#glGc').fill('GC-1005')
  await page.waitForSelector('.gl-customer b')
  await page.locator('#glModal [data-bulk-scan]').click()
  await page.waitForFunction(() => { const i = document.querySelector('#gcbCode'); return Boolean(i) && !i.disabled }, null, { timeout: 5000 })
  await page.waitForTimeout(200)   // the dialog has settled its focus; the scanner types the next parcel at once
  ok('the barcode scanner types into the parcel field, not the customer code', await page.evaluate(() => document.activeElement?.id) !== 'gcbGc')
  await scan('JTE900000000099')
  await page.waitForSelector('#glModal [data-queue] [data-retry]', { timeout: 5000 })
  ok('a parcel sent after the load left is kept to send again, with the reason in Kurdish', await count() === 0
    && (await page.locator('#glModal [data-result]').innerText()).includes('ئەم بارە ئیتر کاڵا وەرناگرێت'))
  await page.locator('#glModal [data-close]').first().click()
  await page.waitForSelector('#glModal', { state: 'detached', timeout: 5000 })

  // The load page: its own button opens the scan.
  await openLoad(page, CARGO_L1)
  await page.locator('.section-head [data-bulk-scan]').click({ timeout: 10000 })
  ok('the load page button opens the many-parcels scan', await seen('#glModal [data-gcb] #gcbGc', 5000))
  await page.evaluate(() => { window.gcLabelReader.scan = async () => ({ gc: null, tracking: 'JTE300000000654', trackingMethod: 'ocr' }) })
  await page.locator('#glModal [data-label-photo]').click()
  await page.waitForSelector('#glModal [data-queue] [data-photo-add]', { timeout: 5000 })
  await page.locator('#gcbGc').fill('GC-1005')
  await page.waitForFunction(() => document.querySelector('#glModal [data-photo-add]') && !document.querySelector('#glModal [data-photo-add]').disabled, null, { timeout: 5000 })
  await page.locator('#glModal [data-photo-add]').click()
  await warning.waitFor({ timeout: 5000 })
  ok('manual acceptance of an unverified OCR number needs a GC check too', await warning.getAttribute('data-reason') === 'missing'
    && !posts.some(p => p.code === 'JTE300000000654'))
  await warning.locator('[data-decision="accept"]').click()
  ok('the waiting photographed parcel can also be received by hand', await seen('#glModal [data-count]:text-is("1")', 5000)
    && posts[posts.length - 1].code === 'JTE300000000654' && posts[posts.length - 1].gc === 'GC-1005' && posts[posts.length - 1].method === 'ocr')
  // Typed by hand, Enter does what the button does: a courier number the reader does not know
  // (FedEx numbers have no known shape) is received, as typed.
  const lastPost = () => posts[posts.length - 1] || {}
  await page.locator('#gcbCode').focus()
  await page.keyboard.type('612345678901234', { delay: 120 })
  await page.keyboard.press('Enter')
  ok('a number typed by hand and Enter is received, as the button would', await seen('#glModal [data-count]:text-is("2")', 5000)
    && lastPost().code === '612345678901234' && lastPost().method === 'manual' && lastPost().gc === 'GC-1005', JSON.stringify(lastPost()))
  // A phone keyboard sends no key codes: also typed by hand.
  await page.locator('#gcbCode').focus()
  for (const ch of '612345678901235') await page.keyboard.insertText(ch)
  await page.keyboard.press('Enter')
  ok('a number typed on a phone keyboard and Enter is received too', await seen('#glModal [data-count]:text-is("3")', 5000)
    && lastPost().code === '612345678901235' && lastPost().method === 'manual', JSON.stringify(lastPost()))
  // A scanner still skips a code it does not know: a fast burst of keys, or a device that puts the
  // whole code in at once. A short code, and a scan after a few keys a person typed, are a scanner's too.
  await scan('712345678901234')
  await page.locator('#gcbCode').focus()
  await page.keyboard.insertText('712345678901235')
  await page.keyboard.press('Enter')
  await scan('81234')
  await page.locator('#gcbCode').focus()
  await page.keyboard.type('123', { delay: 1000 })
  await page.keyboard.type('712345678901236')
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  { const unknown = ['712345678901234', '712345678901235', '81234', '123712345678901236']
    const listed = []
    for (const c of unknown) listed.push(await page.locator(`#glModal [data-skip-add="${c}"]`).count() === 1)
    ok('a scanner still skips a code it does not know, listed so it can be added by hand', !posts.some((p) => unknown.includes(p.code)) && await count() === 3 && listed.every(Boolean),
      listed.join() + ' / ' + posts.slice(-2).map((p) => p.code + ':' + p.method).join()) }
  // Closing redraws load 54 without sending a summary; its answer is slow, and meanwhile staff
  // open load 53. The page must stay on load 53, not jump back to 54 when the late answer comes.
  const gets = load54Gets
  slowLoad54 = 1500
  await page.locator('#glModal [data-close]').first().click()
  await page.waitForSelector('#glModal', { state: 'detached', timeout: 5000 })
  const redrawn = await until(() => load54Gets > gets, 8000)
  await openLoad(page, CARGO_L0)
  await page.waitForTimeout(2500)
  slowLoad54 = 0
  ok('a late answer for the load staff left does not pull the page back to it', redrawn && await page.locator('[data-pick]').count() > 0
    && await page.evaluate((id) => window.gcCargoKit.state.loadId === id, CARGO_L0), String(redrawn))

  // An arrived load: working in its delivery toolbar must not start a scan.
  await page.locator('[data-pick]').first().check({ timeout: 10000 })
  await page.locator('.gl-bulk [data-driver]').click()
  await page.locator('.gl-bulk [data-driver]').fill('REBIN KIA')
  await page.waitForTimeout(500)
  ok('the delivery toolbar of an arrived load does not open the scan', await page.locator('#glModal').count() === 0
    && await page.locator('.gl-toast:has-text("کاڵا وەرناگرێت")').count() === 0 && await page.locator('.gl-bulk [data-driver]').inputValue() === 'REBIN KIA')

  // In the receive form the code is changed and the button pressed before the new code is looked
  // up: the scan is for the code in the field, not for the customer shown a moment before.
  await openLoad(page, CARGO_L1)
  await page.locator('.section-head [data-receive]').click({ timeout: 10000 })
  await page.locator('#glGc').fill('GC-1005')
  await page.waitForSelector('.gl-customer b')
  await page.evaluate(() => {
    const gc = document.querySelector('#glGc')
    gc.value = 'GC-1031'
    gc.dispatchEvent(new Event('input', { bubbles: true }))
    document.querySelector('#glModal [data-bulk-scan]').click()
  })
  await page.waitForFunction(() => !document.querySelector('#gcbCode')?.disabled && /GC-1031/.test(document.querySelector('#glModal [data-customer]')?.textContent || ''), null, { timeout: 5000 }).catch(() => {})
  ok('a code changed just before the many-parcels button is looked up, not swapped for the customer shown before',
    await page.locator('#gcbGc').inputValue() === 'GC-1031' && (await customerText()).includes('GC-1031') && !(await customerText()).includes('GC-1005'), await customerText())
  await page.locator('#glModal [data-close]').first().click()
  await page.waitForSelector('#glModal', { state: 'detached', timeout: 5000 })
  ok('no page errors', !errors.length, errors.join(' | '))
} finally {
  await browser.close()
  server.kill()
  fs.rmSync(tmp, { recursive: true, force: true })
}
if (failures) { console.error(`\n${failures} check(s) failed.`); process.exit(1) }
console.log('\nAll continuous scan checks passed.')
