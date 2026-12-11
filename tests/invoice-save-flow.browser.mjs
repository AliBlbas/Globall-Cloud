#!/usr/bin/env node
// Browser test of the staff invoice form: save an invoice, save its print details, print, and reprint from history.
// Runs the real gc-staff-invoice-system script in Chromium with the Supabase client and the control-plane API stubbed.
// Usage: PLAYWRIGHT_PACKAGE=/path/to/node_modules/playwright node tests/invoice-save-flow.browser.mjs
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const packageRoot = process.env.PLAYWRIGHT_PACKAGE
if (!packageRoot) throw new Error('PLAYWRIGHT_PACKAGE is required')
const { chromium } = await import(pathToFileURL(resolve(packageRoot, 'index.mjs')).href)
const script = readFileSync(join(ROOT, 'gc-staff-invoice-system-20261116.js'), 'utf8')
const API = 'https://ahslifnthiwfkmaswjno.supabase.co/functions/v1/logistics-control-plane'

let failures = 0
const ok = (label, passed, detail = '') => {
  if (passed) console.log(`  ✓ ${label}`)
  else { failures++; console.error(`FAIL ${label}${detail ? ' ' + detail : ''}`) }
}

const savedRow = {
  id: '11111111-1111-4111-8111-111111111111', invoice_number: 'INVOICE-2026-01009', shipment_id: 'ship-1', currency: 'USD',
  status: 'issued', subtotal: 16.6, total: 16.6, paid_total: 0, previous_debt: 0, additional_charges: 0, receipt_no: '1009',
  bill_to_name: 'GC-MTI', bill_to_address: 'HAWLER', invoice_date: '2026-12-08', iqd_exchange_rate: 1680, total_iqd: 27888,
  line_items: [{ description: 'E.L.C', quantity: 0.9, basis: 'PER KG', unit_price: 4, amount: 3.6 }, { description: 'SHEIN', quantity: 10.4, basis: 'PER KG', unit_price: 1.25, amount: 13 }],
  // What the invoice upsert returns once the new columns exist: the print fields are still empty at that point.
  shipment_date: null, shipment_description: null, box_count: null, pcs_count: null, customer_mobile: null, customer_mobile2: null,
}

const browser = await chromium.launch({ args: ['--no-sandbox'] })
const scenario = async (label, { rpcFails = false, paymentFails = false, history = [] } = {}) => {
  const page = await browser.newPage()
  const posts = []
  await page.route((url) => url.href.startsWith(API), async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() === 'POST') {
      const body = JSON.parse(request.postData() || '{}')
      posts.push(body.action)
      if (body.action === 'upsert_invoice') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ item: savedRow }) })
      if (body.action === 'record_payment' && paymentFails) return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'Payment exceeds the invoice balance' }) })
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ item: {} }) })
    }
    if (url.searchParams.get('kind') === 'invoice_options') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ exchange_rate_usd_iqd: 1680, items: [{ id: 'ship-1', customer_gc_code: 'GC-MTI', customer_name: 'GC-MTI', created_at: '2026-11-23T10:00:00Z', operational_status: 'arrived' }] }) })
    }
    if (url.searchParams.get('kind') === 'invoices') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ items: history }) })
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{}' })
  })
  await page.route((url) => !url.href.startsWith(API) && url.protocol.startsWith('http'), (route) => route.fulfill({ status: 200, body: '' }))
  await page.setContent('<!doctype html><html><body><div id="view"><div class="section-head"><div class="actions"></div></div><h2>FINANCE CONTROL</h2></div></body></html>')
  await page.evaluate(({ failRpc }) => {
    window.__rpc = []
    window.gcSupabase = {
      auth: { getSession: async () => ({ data: { session: { access_token: 'test-token' } } }) },
      rpc: async (name, args) => {
        window.__rpc.push({ name, args })
        if (failRpc) return { data: null, error: { message: 'function public.set_shipment_invoice_print_details does not exist' } }
        return { data: { id: args.p_invoice_id, shipment_date: args.p_shipment_date, shipment_description: args.p_shipment_description, box_count: args.p_box_count, pcs_count: args.p_pcs_count, customer_mobile: args.p_customer_mobile, customer_mobile2: args.p_customer_mobile2 }, error: null }
      },
    }
  }, { failRpc: rpcFails })
  await page.addScriptTag({ content: script })
  return { page, posts }
}

const fillAndSave = async (page, { amountPaid = '' } = {}) => {
  await page.click('#gcInvoiceTemplateBtn')
  const form = page.locator('form').filter({ has: page.locator('[name=invoice_number]') })
  await page.waitForFunction(() => document.querySelectorAll('select[name=shipment_id] option').length > 1)
  await form.locator('[name=invoice_number]').fill('INVOICE-2026-01009')
  await form.locator('[name=shipment_id]').selectOption('ship-1')
  await form.locator('[name=invoice_date]').fill('2026-12-08')
  await form.locator('[name=receipt_no]').fill('1009')
  await form.locator('[name=bill_to_address]').fill('HAWLER')
  await form.locator('[name=customer_mobile]').fill('0750 000 00 00')
  await form.locator('[name=customer_mobile2]').fill('0750 111 11 11')
  await form.locator('[name=box_count]').fill('1')
  await form.locator('[name=pcs_count]').fill('2')
  const rows = page.locator('[data-invoice-line]')
  while (await rows.count() < 2) await page.click('#gcAddInvoiceLine')
  const items = [['E.L.C', '0.9', 'PER KG', '4'], ['SHEIN', '10.4', 'PER KG', '1.25']]
  for (let i = 0; i < 2; i++) {
    const row = rows.nth(i)
    await row.locator('[name=description]').fill(items[i][0])
    await row.locator('[name=quantity]').fill(items[i][1])
    await row.locator('[name=basis]').fill(items[i][2])
    await row.locator('[name=unit_price]').fill(items[i][3])
  }
  if (amountPaid) await form.locator('[name=amount_paid]').fill(amountPaid)
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.click('#gcSaveInvoice')])
  await page.waitForFunction(() => /پاشەکەوت کرا|نەکران/.test(document.getElementById('gcInvoiceMsg')?.textContent || ''), null, { timeout: 10000 })
  await popup.waitForFunction(() => document.querySelector('.gc-classic'), null, { timeout: 10000 })
  return { html: await popup.content(), message: await page.locator('#gcInvoiceMsg').textContent() }
}

console.log('Invoice save flow (browser)')
{
  const { page, posts } = await scenario('rpc ok')
  const { html, message } = await fillAndSave(page)
  const rpc = await page.evaluate(() => window.__rpc)
  const args = rpc[0]?.args || {}
  ok('the invoice is saved through the control plane', posts.includes('upsert_invoice'), JSON.stringify(posts))
  ok('the print details are saved for that invoice', rpc.length === 1 && rpc[0].name === 'set_shipment_invoice_print_details' && args.p_invoice_id === savedRow.id, JSON.stringify(rpc))
  ok('BOX, PCS, mobile, phone and shipment date are sent; an empty description is sent as null',
    args.p_box_count === 1 && args.p_pcs_count === 2 && args.p_customer_mobile === '0750 000 00 00' && args.p_customer_mobile2 === '0750 111 11 11' && args.p_shipment_date === '2026-11-23' && args.p_shipment_description === null, JSON.stringify(args))
  ok('the printout shows the typed BOX, PCS, mobile and phone even though the saved row had them empty',
    html.includes('BOX: 1') && html.includes('PCS: 2') && html.includes('MOBILE : 0750 000 00 00') && html.includes('Phone : 0750 111 11 11') && html.includes('LOCATION: HAWLER'))
  ok('the printout lists the goods and the workbook totals', html.includes('Shipment: E.L.C • SHEIN') && html.includes('$16.60') && html.includes('IQD 27,888'))
  ok('staff see the normal saved message', message.includes('فاتورە پاشەکەوت کرا و ئامادەی چاپە'), message)
  await page.close()
}
{
  const { page } = await scenario('rpc fails', { rpcFails: true })
  const { html, message } = await fillAndSave(page)
  ok('if saving the print details fails, the invoice still prints with the typed values', html.includes('BOX: 1') && html.includes('PCS: 2') && html.includes('MOBILE : 0750 000 00 00'))
  ok('and staff get a warning that a reprint will not show them', message.includes('BOX / PCS / مۆبایل') && message.includes('نەکران'), message)
  await page.close()
}
{
  const { page, posts } = await scenario('payment and details fail', { rpcFails: true, paymentFails: true })
  const { message } = await fillAndSave(page, { amountPaid: '5' })
  ok('a payment is attempted when an amount is entered', posts.includes('record_payment'), JSON.stringify(posts))
  ok('when the payment and the print details both fail, staff see both warnings',
    message.includes('پارەدان تۆمار نەکرا') && message.includes('Payment exceeds the invoice balance') && message.includes('BOX / PCS / مۆبایل'), message)
  await page.close()
}
{
  const stored = { ...savedRow, shipment_date: '2026-11-23', box_count: 1, pcs_count: 2, customer_mobile: '0750 000 00 00', customer_mobile2: '0750 111 11 11' }
  const { page } = await scenario('history', { history: [stored] })
  await page.waitForSelector('[data-gc-invoice-reprint]')
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.click('[data-gc-invoice-reprint]')])
  await popup.waitForFunction(() => document.querySelector('.gc-classic'), null, { timeout: 10000 })
  const html = await popup.content()
  ok('a reprint from Invoice History shows the saved BOX, PCS, mobile, phone and shipment date',
    html.includes('BOX: 1') && html.includes('PCS: 2') && html.includes('MOBILE : 0750 000 00 00') && html.includes('Phone : 0750 111 11 11') && html.includes('<b>23.11.2026</b>'))
  await page.close()
}
await browser.close()
if (failures) { console.error(`${failures} invoice save flow check(s) failed.`); process.exit(1) }
console.log('Invoice save flow (browser): all checks passed.')
