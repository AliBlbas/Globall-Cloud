// Renders the classic invoice with the figures of the Globall Cloud Excel invoice (INVOICE-2026-01009) and checks the
// printout field by field. Run directly to also write the HTML: node tests/invoice-classic-render.mjs --out file.html
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = readFileSync(join(ROOT, 'gc-staff-invoice-system-20261116.js'), 'utf8')

// Just enough of a browser for the script to load; it mounts nothing because there is no finance view.
const window = {}
const sandbox = {
  window,
  document: { getElementById: () => null, body: {}, createElement: () => ({}) },
  MutationObserver: class { observe() {} },
  setInterval: () => 0,
  setTimeout: () => 0,
  console,
  crypto: globalThis.crypto,
}
vm.createContext(sandbox)
vm.runInContext(source, sandbox)

let steps = []
const render = (data) => {
  let html = ''
  steps = []
  const win = {
    closed: false, focus() {}, print() { steps.push('print') },
    addEventListener(type, start) { steps.push('waits for ' + type); win.start = start },
    document: { open() {}, write(chunk) { html += chunk }, close() { steps.push('page complete'); win.start?.(); win.start?.() } },
  }
  window.gcInvoicePrint(data, win)
  return html
}

export const sample = {
  invoice_number: 'INVOICE-2026-01009',
  invoice_date: '2026-12-08',
  shipment_date: '23-24.11.2026',
  receipt_no: '1009',
  bill_to_name: 'GC-MTI',
  bill_to_address: 'HAWLER',
  customer_mobile: '0750 000 00 00',
  customer_mobile2: '0750 000 00 00',
  shipment_description: '',
  box_count: 1,
  pcs_count: 2,
  line_items: [
    { description: 'E.L.C', quantity: 0.9, basis: 'PER KG', unit_price: 4, amount: 3.6 },
    { description: 'SHEIN', quantity: 10.4, basis: 'PER KG', unit_price: 1.25, amount: 13 },
  ],
  subtotal: 16.6,
  previous_debt: 0,
  additional_charges: 0,
  total: 16.6,
  paid_total: 0,
  iqd_exchange_rate: 1680,
  total_iqd: 27888,
}

let failures = 0
const ok = (label, passed, detail = '') => {
  if (passed) console.log(`  ✓ ${label}`)
  else { failures++; console.error(`FAIL ${label}${detail ? ' ' + detail : ''}`) }
}

console.log('Classic invoice rendering')
// A reprint from Invoice History passes the saved row, which has no theme.
const html = render({ ...sample })
const has = (text) => html.includes(text)
ok('a saved invoice without a theme prints the classic layout', has('★• INVOICE _ GLOBALL CLOUD •★') && has('class="gc-classic"'))
ok('the page reads left to right like the workbook and uses the invoice logo', has('<html lang="ckb" dir="ltr">') && has('src="/invoice-logo.png"'))
ok('header, invoice number and unpaid status', has('<h1>GLOBALL CLOUD</h1>') && has('INVOICE-2026-01009') && has('UNPAID • نەدراوە'))
ok('dates print as DD.MM.YYYY and free text stays as typed', has('<b>08.12.2026</b>') && has('<b>23-24.11.2026</b>'))
ok('customer, receipt number, box and pcs', has('Customer: GC-MTI') && has('<b>1009</b>') && has('BOX: 1') && has('PCS: 2'))
ok('shipment line lists the goods when no description was typed', has('Shipment: E.L.C • SHEIN'))
ok('location, mobile and phone use the workbook labels', has('LOCATION: HAWLER') && has('MOBILE : 0750 000 00 00') && has('Phone : 0750 000 00 00'))
ok('item rows keep entered quantities and $ amounts', has('<td>E.L.C</td><td>0.9</td><td>PER KG</td><td>$4.00</td><td>$3.60</td>') && has('<td>SHEIN</td><td>10.4</td><td>PER KG</td><td>$1.25</td><td>$13.00</td>'))
ok('the table always has 10 rows, empty ones showing $0.00', html.split('<tr><td>&nbsp;</td><td></td><td></td><td></td><td>$0.00</td></tr>').length - 1 === 8)
ok('subtotal, previous debt, charges and total in USD', has('کۆی کاڵا</td><td>$16.60</td>') && has('قەرزی پێشوو</td><td>$0.00</td>') && has('خەرجی زیادە</td><td>$0.00</td>') && has('کۆی گشتی بە دۆلار</td><td>$16.60</td>'))
ok('rate, amount paid, balance due and total in IQD', has('IQD1,680') && has('<div class="paid-value"><b>$0.00</b>') && has('ماوە دەبێتە قەرز</div><div class="value"><b>$16.60</b>') && has('<b>IQD 27,888</b>'))
ok('footer address, contacts and thanks', has('هەولێر - هەولێری نوێ، تەنیشت پەیمانگای گەشە') && has('0772 944 1884 • 0750 768 1884 • 0750 429 1341') && has('Thank you for your business with Globall Cloud.'))

ok('the page that opens the window prints it once, when it has loaded; the site allows no script inside it',
  !/<script/i.test(html) && steps.join(', ') === 'waits for load, page complete, print', steps.join(', '))
const paidHtml = render({ ...sample, paid_total: 16.6, theme: 'classic' })
ok('a fully paid invoice shows PAID and a $0.00 balance', paidHtml.includes('PAID • دراوە') && paidHtml.includes('ماوە دەبێتە قەرز</div><div class="value"><b>$0.00</b>'))
const partHtml = render({ ...sample, paid_total: 10 })
const adjusted = render({ ...sample, discount: 2, tax: 0.25, total: 14.85, total_iqd: 24948 })
ok('USD tax and discount are itemized when present', adjusted.includes('داشکاندن</td><td>−$2.00') && adjusted.includes('باج</td><td>$0.25') && adjusted.includes('<b>$14.85</b>'))
const fullyDiscounted = render({ ...sample, discount: 16.6, total: 0, total_iqd: 0 })
ok('an explicit zero total survives a reprint', fullyDiscounted.includes('کۆی گشتی بە دۆلار</td><td>$0.00') && fullyDiscounted.includes('<b>IQD 0</b>'))
ok('cancelled invoices and drafts are identified on print', render({ ...sample, status: 'void' }).includes('VOID •') && render({ ...sample, status: 'draft', currency: 'AED' }).includes('DRAFT •'))
ok('legacy shipment dates are printed as plain text', render({ ...sample, shipment_date: '12 <tag>' }).includes('12 &lt;tag&gt;'))
ok('a part payment shows PARTIALLY PAID and the remaining $6.60', partHtml.includes('PARTIALLY PAID') && partHtml.includes('<b>$6.60</b>'))
const typed = render({ ...sample, shipment_description: 'SHEIN - BOX' })
ok('a typed shipment description wins over the item list', typed.includes('Shipment: SHEIN - BOX') && !typed.includes('Shipment: E.L.C'))
const escaped = render({ ...sample, bill_to_name: '<img src=x onerror=alert(1)>' })
ok('customer text is HTML-escaped', escaped.includes('Customer: &lt;img src=x onerror=alert(1)&gt;') && !escaped.includes('<img src=x'))
const iqd = render({ ...sample, invoice_number: 'GC-SHOP-ABC123', currency: 'IQD', total: 27888, subtotal: 27888, paid_total: 0 })
ok('IQD has its own headings, without dollar or exchange captions', iqd.includes('TOTAL IQD') && !iqd.includes('TOTAL USD') && !iqd.includes('1 USD ='))
const aed = render({ ...sample, currency: 'AED', theme: 'classic' })
ok('a USD-only template cannot override the saved currency', aed.includes('TOTAL AED') && !aed.includes('TOTAL USD') && !aed.includes('class="gc-classic"'))
ok('a saved invoice in another currency keeps its currency instead of printing $', !iqd.includes('class="gc-classic"') && iqd.includes('27,888.00 IQD') && !iqd.includes('$27,888'))
const usdLower = render({ ...sample, currency: 'usd' })
ok('a saved USD invoice (any case) reprints in the classic layout', usdLower.includes('class="gc-classic"'))
const modern = render({ ...sample, theme: 'modern' })
ok('the other designs are printed in the same way', !/<script/i.test(modern) && steps.join(', ') === 'waits for load, page complete, print', steps.join(', '))
ok('another design can still be chosen explicitly', !modern.includes('class="gc-classic"') && modern.includes('INVOICE-2026-01009'))

// The save flow itself is covered in a browser by tests/invoice-save-flow.browser.mjs; these guard the wiring in npm test.
ok('saving an invoice also saves its print details (BOX, PCS, mobile, phone, dates)', source.includes("client.rpc('set_shipment_invoice_print_details'") && source.includes('p_invoice_id: invoice.id'))
ok('the first print keeps the typed BOX/PCS/mobile even when the saved row has them empty', /\.\.\.invoice,\s*\/\/[^\n]*\n\s*shipment_date: data\.shipment_date,[\s\S]{0,260}customer_mobile2: data\.customer_mobile2,/.test(source))

const outIndex = process.argv.indexOf('--out')
if (outIndex > -1 && process.argv[outIndex + 1]) writeFileSync(process.argv[outIndex + 1], html)

if (failures) { console.error(`${failures} invoice rendering check(s) failed.`); process.exit(1) }
console.log('Classic invoice rendering: all checks passed.')
