// What staff print besides the carton labels of a load: a customer's cargo account, the list of a load, the finance invoice, a customer's code,
// and the receipts and labels of the warehouse's receiving list.
// Everything below is synthetic; nothing reaches the live system.
import assert from 'node:assert/strict';
import { launchStaffBrowser, onlySiteGet, staffPage } from './harness/staff-page.mjs';

const browser = await launchStaffBrowser(), chromium = browser.browserType().name() === 'chromium';
const customer = { id: 'c0000000-0000-4000-8000-000000000001', gc_code: 'GC-1005', code: 'GC-1005', name: 'شیلان ئەحمەد', phone: '+9647500000000', is_active: true };
const account = {
  customer: { key: 'GC-1005', gc_code: 'GC-1005', name: customer.name, whatsapp_phone: customer.phone }, fx_iqd_per_usd: 1680, balance: { paid_usd: 100, due_usd: 41.25 },
  payments: [{ id: 'p1', load_id: 'l1', received_on: '2026-12-20', amount: 100, currency: 'USD', amount_usd: 100, method: 'cash' }],
  lines: ['SHEIN', 'COSMETICS', 'CAR PARTS'].map((item_type, i) => ({ id: 'i' + i, load_id: 'l1', load_code: '53', origin: 'dubai', mode: 'land', item_type, boxes: i + 1, pieces: 0, billing_unit: 'kg',
    weight_kg: 31.4, rate_usd_per_kg: 1.5, amount_usd: 47.1, fx_iqd_per_usd: 1680, payment_status: 'unpaid' })) };
const invoice = { invoice_number: 'INV-SYNTHETIC', receipt_no: '58', status: 'issued', currency: 'USD', invoice_date: '2026-12-25', bill_to_name: customer.name, bill_to_address: 'Erbil', customer_mobile: '0750 000 0000',
  iqd_exchange_rate: 1680, total: 16.6, subtotal: 16.6, paid_total: 0, line_items: [{ description: 'SHEIN', quantity: 10.4, basis: 'PER KG', unit_price: 1.25, amount: 13 }, { description: 'E.L.C', quantity: 0.9, basis: 'PER KG', unit_price: 4, amount: 3.6 }] };

const noPrinter = () => { window.printed = 0; window.print = () => { window.printed++; }; };
const open = (tab, more = {}) => staffPage(browser, { tab, overrides: { ...more, 'fn:operations-v4/': url => url.searchParams.get('kind') === 'customers' ? { items: [customer], count: 1 } : { items: [], count: 0 } },
  beforeNavigate: p => p.context().addInitScript(noPrinter) });
const theme = (p, x) => p.evaluate(x => { localStorage.setItem('gc-staff-theme', x); document.documentElement.dataset.gcTheme = x; }, x);
const pages = async (p, options) => (await p.pdf(options)).toString('latin1').match(/\/Type\s*\/Page\b/g).length;
// What stands on the paper: the parts of the page that take room, and the colour behind them.
const paper = p => p.evaluate(() => ({ seen: [...document.body.children].filter(n => n.getBoundingClientRect().height).map(n => n.id || n.tagName),
  white: [document.documentElement, document.body].every(n => getComputedStyle(n).backgroundColor === 'rgb(255, 255, 255)' && getComputedStyle(n).backgroundImage === 'none') }));

try {
  // The account of a customer; the list of a load is printed by the same function. An iPhone reports the end of printing while its print
  // window is still open and draws the page again when the paper is changed there: the sheet stays, unseen, until the page is touched.
  {
    const { page: p, errors, context } = await open('loads-dubai');
    await p.waitForFunction(() => window.gcCargoOps?.printInvoice && window.gcCargoKit);
    let n = 0;
    for (const x of ['dark', 'light']) {
      await theme(p, x); await p.waitForTimeout(60);
      await p.evaluate(a => window.gcCargoOps.printInvoice(a, null), account);
      await p.waitForFunction(n => window.printed === n, ++n);
      await p.evaluate(() => { window.dispatchEvent(new Event('afterprint')); });
      assert.equal(await p.locator('#gcoPrintSheet').count(), 1, 'the sheet is still there for the next paper size');
      assert.equal(await p.locator('#gcoPrintSheet').isVisible(), false);
      await p.emulateMedia({ media: 'print' });
      assert.deepEqual(await paper(p), { seen: ['gcoPrintSheet'], white: true }, x);
      // Safari leaves out a picture that the page may skip while it is off the screen, and the sheet never is on the screen.
      assert.deepEqual(await p.locator('#gcoPrintSheet img').evaluate(n => [getComputedStyle(n).contentVisibility, n.naturalWidth > 0]), ['visible', true], 'the logo is printed');
      if (chromium) assert.equal(await pages(p, { preferCSSPageSize: true }), 1);
      await p.emulateMedia({ media: 'screen' });
      // Two quick taps print once.
      await p.evaluate(a => { window.gcCargoOps.printInvoice(a, null); window.gcCargoOps.printInvoice(a, 'l1'); }, account);
      await p.waitForFunction(n => window.printed === n, ++n);
      await p.waitForTimeout(700);
      assert.deepEqual(await p.evaluate(() => [window.printed, document.querySelectorAll('#gcoPrintSheet').length, document.querySelectorAll('#gcoPrintPage').length]), [n, 1, 1]);
      await p.locator('#pageTitle').click();
      await p.waitForFunction(() => !document.querySelector('#gcoPrintSheet,#gcoPrintPage,.gco-printing'));
    }
    assert.deepEqual(errors, []);
    await context.close();
  }

  // The finance invoice opens in a window of its own. The site allows no script inside it, so the page must start the printing.
  // Chromium never answers such a window while the test filters the network, so a plain page of the site opens it here.
  {
    const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin, errors = [], asked = [];
    const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    if (!chromium) await context.route('**/*', onlySiteGet(baseURL));
    await context.addInitScript(noPrinter);
    const p = await context.newPage();
    p.on('pageerror', e => errors.push(e.message));
    p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    p.on('popup', w => { w.on('request', r => asked.push(r.url())); w.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); });
    await p.goto('/services/');
    await p.addScriptTag({ url: '/gc-staff-invoice-system-20261116.js' });
    for (const x of ['classic', 'modern', 'dark']) {
      const [w] = await Promise.all([p.waitForEvent('popup'), p.evaluate(data => { window.gcInvoicePrint(data, window.open('', '_blank')); }, { ...invoice, theme: x })]);
      await w.waitForFunction(() => window.printed === 1, null, { timeout: 2500 });
      assert.ok(await w.evaluate(() => document.images.length === 1 && document.images[0].naturalWidth > 0), 'the logo is there before the printing starts');
      await w.emulateMedia({ media: 'print' });
      await w.setViewportSize({ width: 794, height: 200 });
      const [height, colour] = await w.evaluate(() => [document.documentElement.scrollHeight, getComputedStyle(document.body).backgroundColor]);
      assert.ok(height < 1050, x + ': a short invoice must not be as high as the page (1122), or Safari adds an empty sheet: ' + height);
      const paperColour = { classic: 'rgb(255, 255, 255)', modern: 'rgb(245, 249, 252)', dark: 'rgb(9, 21, 35)' }[x];
      assert.equal(colour, paperColour, 'the rest of the page has the colour of the invoice');
      // Safari prints no colour behind the page itself: a shadow of the invoice, which takes no room, fills the sheet there.
      if (x !== 'classic') assert.equal(await w.locator('.invoice').evaluate(n => getComputedStyle(n).boxShadow.replace(/[\d.]+(?=px)/g, Math.round)), paperColour + ' 0px 567px 0px 567px');
      if (chromium) assert.equal(await pages(w, { preferCSSPageSize: true, printBackground: true }), 1);
      // Once only: the page has a second way to start the printing, for a logo that never comes.
      if (x === 'classic') await w.waitForTimeout(3200);
      assert.equal(await w.evaluate(() => window.printed), 1);
      await w.close();
    }
    assert.deepEqual([...new Set(asked)], [baseURL + '/invoice-logo.png'], 'the invoice asks for the logo and nothing else');
    // A logo that never comes does not hold the invoice back.
    await context.route('**/invoice-logo.png', () => {});
    const [w] = await Promise.all([p.waitForEvent('popup'), p.evaluate(data => { window.gcInvoicePrint(data, window.open('', '_blank')); }, invoice)]);
    await w.waitForFunction(() => window.printed === 1, null, { timeout: 6000 });
    assert.deepEqual(errors, []);
    await context.close();
  }

  // The QR and barcode of a customer: the codes only, not the page behind them.
  {
    const { page: p, errors, context } = await open('customers');
    await p.locator('[data-customer-code]').first().click();
    await p.locator('#gcBarcode rect').first().waitFor({ state: 'attached' });
    assert.equal(await p.locator('#gcModal p bdi').last().evaluate(n => n.dir + n.textContent), 'ltr' + customer.phone, 'the plus sign stays in front of the number');
    for (const x of ['dark', 'light']) {
      await theme(p, x); await p.waitForTimeout(60);
      await p.emulateMedia({ media: 'print' });
      await p.setViewportSize({ width: 744, height: 1052 });
      assert.deepEqual(await paper(p), { seen: ['gcModal'], white: true }, x);
      const inside = await p.evaluate(() => ['.modal-head', '.modal-foot', '#gcQr svg', '#gcBarcode'].map(s => { const r = document.querySelector('#gcModal ' + s).getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= innerWidth; }));
      assert.deepEqual(inside, [false, false, true, true]);
      // Drawn as lines, not as a picture: Safari's print turns a canvas black. No frame of the window is left on the paper.
      assert.deepEqual(await p.evaluate(() => [document.querySelectorAll('#gcModal canvas').length, ...['.modal', '.gc-modal-body'].map(s => getComputedStyle(document.querySelector('#gcModal ' + s)).borderWidth)]), [0, '0px', '0px']);
      if (chromium) assert.equal(await pages(p, { format: 'A4', printBackground: true }), 1);
      await p.emulateMedia({ media: 'screen' });
      await p.setViewportSize({ width: 390, height: 844 });
    }
    await p.locator('#printCode').click();
    assert.equal(await p.evaluate(() => window.printed), 1);
    assert.deepEqual(errors, []);
    await context.close();
  }

  // The receipts and labels of the receiving list. Safari knows no named pages: it takes the first page rule for every paper, so each
  // window has one rule, that of its own paper. There a label must stand on a 100 × 150 mm sheet at 333 × 499 px, a receipt on A4 at 672 × 981.
  {
    const receipt = { id: 'receipt-1', customer_name: customer.name, directory_customer_name: customer.name, location: 'Dubai', source_warehouse: 'Dubai', origin: 'Dubai', destination: 'Erbil', gc_code_detected: customer.gc_code,
      customer_phone: customer.phone, batch_code: 'B-123', barcode: 'QA-5678', received_at: '2026-12-03T09:00:00Z', carton_count: 3, weight_actual: 7, created_by_name: 'سارا', product_type: 'SHEIN' };
    const { page: p, errors, context } = await open('wh-dubai', { 'fn:warehouse-receiving/': { items: [receipt] } });
    await p.click('[data-wv=receipts]');
    await p.fill('#warehouseSearch', 'B-123');
    await p.click('#gcReceiptLabelStudioBtn');
    for (const [kind, size, rule, width, most, sheets] of [['Receipt', 'a4', '210mm 297mm', 672, 981, 1], ['Label', 'thermal', '100mm 150mm', 333, 499, 3], ['Both', '', '210mm 297mm', 672, 981, 3], ['Receipt', 'thermal', '80mm 220mm', 269, 720, 1]]) {
      if (size) await p.selectOption('#gcRl' + kind + 'Paper', size);
      const [w] = await Promise.all([p.waitForEvent('popup'), p.click('#gcRlPrint' + kind)]);
      await w.waitForFunction(() => window.printed === 1, null, { timeout: chromium ? 6000 : 2500 });
      const logo = await w.evaluate(() => [...document.querySelectorAll('header img')].map(n => [new URL(n.src).pathname, new URL(n.src).origin === origin, n.naturalWidth > 0]).at(0));
      assert.deepEqual(logo, ['/logo-icon.png', true, chromium ? logo[2] : true], 'the logo is there before the printing starts');
      await w.emulateMedia({ media: 'print' });
      await w.setViewportSize({ width, height: 400 });
      const found = await w.evaluate(() => {
        const rules = [...document.styleSheets].flatMap(s => [...s.cssRules]).filter(r => r instanceof CSSPageRule), high = s => Math.max(0, ...[...document.querySelectorAll(s)].map(n => n.offsetHeight));
        const sheet = [...document.querySelectorAll('.label-sheet .shipping-label')].map(n => n.getBoundingClientRect());
        return { rules: rules.map(r => r.selectorText + '|' + r.style.getPropertyValue('size')), high: high('.receipt,.shipping-label'), wide: document.documentElement.scrollWidth, inRow: sheet.filter(r => Math.abs(r.top - sheet[0].top) < 2).length,
          grid: sheet.length ? getComputedStyle(document.querySelector('.label-sheet')).display : '' };
      });
      assert.deepEqual(found.rules.map(r => r.replace(/A4/i, '210mm 297mm')), ['|' + rule], kind + ' ' + size + ' has one page rule, the one of its paper');
      assert.ok(found.high > 100 && found.high <= most, `${kind} ${size} must fit on one sheet in Safari: ${found.high} of ${most} px`);
      assert.ok(found.wide <= width, `${kind} ${size} is wider than the paper: ${found.wide} of ${width} px`);
      // Two labels beside each other on A4. Safari cuts the rows of a grid in two at the end of a sheet, so they stand in lines of text.
      if (kind === 'Both') assert.deepEqual([found.inRow, found.grid], [2, 'block']);
      if (chromium) assert.equal(await pages(w, { preferCSSPageSize: true, printBackground: true }), sheets, kind + ' ' + size);
      if (!chromium && kind === 'Both') await w.waitForTimeout(3200);
      assert.equal(await w.evaluate(() => window.printed), 1, 'printed once');
      await w.close();
    }
    assert.deepEqual(errors, []);
    await context.close();
  }

  // The carton labels in the details of one receipt: two in a row, none cut in two at the end of a sheet.
  {
    const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
    const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    if (!chromium) await context.route('**/*', onlySiteGet(baseURL));
    await context.addInitScript(noPrinter);
    const p = await context.newPage();
    await p.goto('/services/');
    await p.evaluate(() => {
      const box = document.createElement('div');
      box.id = 'gcModal';
      box.innerHTML = '<section class="warehouse-carton-manifest-card"><div class="card-head"></div>' + Array.from({ length: 12 }, (_, i) => `<div class="warehouse-carton-row"><b class="mono">GC-1005-0A1B2C3D4E5F-C${i + 1}</b><small>${i + 1} / 12</small></div>`).join('') + '</section>';
      document.body.append(box);
    });
    await p.addScriptTag({ url: '/vendor/JsBarcode-3.11.6.all.min.js' });
    await p.addScriptTag({ url: '/gc-staff-carton-tools-20261017.js' });
    const [w] = await Promise.all([p.waitForEvent('popup'), p.click('#gcModal .card-head button')]);
    await w.waitForFunction(() => window.printed === 1);
    await w.emulateMedia({ media: 'print' });
    await w.setViewportSize({ width: 672, height: 981 });
    assert.deepEqual(await w.evaluate(() => {
      const labels = [...document.querySelectorAll('.label')].map(n => n.getBoundingClientRect());
      return [labels.length, getComputedStyle(document.querySelector('.grid')).display, new Set(labels.map(r => Math.round(r.top))).size, labels.every(r => r.left >= 0 && r.right <= innerWidth), labels[0].width > 300];
    }), [12, 'block', 6, true, true]);
    await context.close();
  }
  console.log('PASS staff printing: cargo account, finance invoice, customer code, receipts and labels of the receiving list');
} finally { await browser.close(); }
