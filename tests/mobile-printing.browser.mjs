// Run the actual staff actions and the bundled native shim against synthetic data.
// Only the operating system's transport and its print sheet are simulated.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';

const customer = { id: 'c0000000-0000-4000-8000-000000000001', gc_code: 'GC-1005', code: 'GC-1005', name: 'شیلان ئەحمەد', phone: '+9647500000000', is_active: true };
const invoice = { invoice_number: 'INV-SYNTHETIC', receipt_no: '58', status: 'issued', currency: 'USD', invoice_date: '2026-12-25', bill_to_name: customer.name, bill_to_address: 'Erbil', customer_mobile: '0750 000 0000',
  iqd_exchange_rate: 1680, total: 16.6, subtotal: 16.6, paid_total: 0, line_items: [{ description: 'SHEIN', quantity: 10.4, basis: 'PER KG', unit_price: 1.25, amount: 13 }, { description: 'E.L.C', quantity: 0.9, basis: 'PER KG', unit_price: 4, amount: 3.6 }] };
const receipt = { id: 'receipt-1', customer_name: customer.name, directory_customer_name: customer.name, location: 'Dubai', source_warehouse: 'Dubai', origin: 'Dubai', destination: 'Erbil', gc_code_detected: customer.gc_code,
  customer_phone: customer.phone, batch_code: 'B-123', barcode: 'QA-5678', received_at: '2026-12-03T09:00:00Z', carton_count: 3, weight_actual: 7, created_by_name: 'سارا', product_type: 'SHEIN' };

const browser = await launchStaffBrowser(), apple = browser.browserType().name() === 'webkit';
const path = apple ? '../mobile/ios/GloballCloud/share.js' : '../mobile/android/app/src/main/assets/share.js';
const bridge = readFileSync(new URL(path, import.meta.url), 'utf8');

try {
  const { page, context, errors } = await staffPage(browser, {
    tab: 'wh-dubai', overrides: { 'fn:warehouse-receiving/': { items: [receipt] } }
  });
  await page.evaluate(apple => {
    const x = window.printQA = { calls: [], prints: [], errors: [], external: [], before: 0, after: 0 };
    window.alert = message => x.errors.push(message);
    window.open = (...args) => { x.external.push(args); return null; };
    addEventListener('beforeprint', () => x.before++);
    addEventListener('afterprint', () => x.after++);
    async function packet(raw) {
      const m = JSON.parse(raw);
      x.calls.push(m.op);
      if (m.op === 'printBegin') { x.size = m.size; x.received = 0; x.parts = []; }
      if (m.op === 'printBytes') {
        const bytes = Uint8Array.from(atob(m.payload), c => c.charCodeAt(0));
        if (bytes.length > 49152) return 'error';
        x.received += bytes.length;
        x.parts.push(bytes);
      }
      if (m.op === 'printDocument') {
        const html = await new Blob(x.parts).text();
        x.prints.push({ html, size: x.size, received: x.received });
        return x.cancel ? 'cancel' : 'ok';
      }
      return 'ok';
    }
    if (apple) {
      Object.defineProperty(window, 'webkit', { configurable: true, value: { messageHandlers: { gcShare: { postMessage: packet } } } });
    } else {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = async event => port1.postMessage(await packet(event.data));
      x.host = port1;
      x.port = port2;
    }
  }, apple);
  await page.evaluate(bridge.replace('https://globallcloud.com', new URL(page.url()).origin));
  if (!apple) await page.evaluate(() => {
    dispatchEvent(new MessageEvent('message', { data: 'gc.share.1', source: null, ports: [window.printQA.port] }));
  });
  const header = '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" ' +
    'content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src data:; base-uri \'none\'; form-action \'none\'">';
  async function preview(n, selector, expectedCount, expectedText, sheets) {
    await page.waitForFunction(n => printQA.prints.length >= n || printQA.errors.length, n, { timeout: 16000 });
    assert.deepEqual(await page.evaluate(() => printQA.errors), []);
    const { html, received, size } = await page.evaluate(i => printQA.prints[i], n - 1);
    assert.equal(received, size);
    assert.equal(Buffer.byteLength(html), size);
    assert.ok(size > 0 && size <= 12 * 1024 * 1024);
    const sheet = await context.newPage(), requests = [];
    sheet.on('request', req => requests.push(req.url()));
    await sheet.setContent(header + html);
    await sheet.emulateMedia({ media: 'print' });
    assert.equal(await sheet.locator(selector).count(), expectedCount, selector);
    assert.ok((await sheet.locator('body').textContent()).includes(expectedText), expectedText);
    assert.equal(await sheet.locator('script,iframe,object,embed,input,form,a[href],[onload],[onclick],[onerror]').count(), 0);
    assert.deepEqual(requests, []);
    if (n < 3) {
      const codes = await sheet.locator('svg[data-barcode]').evaluateAll(nodes =>
        nodes.map(node => ({ value: node.dataset.barcode, bars: node.querySelectorAll('rect').length })));
      assert.ok(codes.length >= expectedCount && codes.every(code => code.value && code.bars > 1), JSON.stringify(codes));
    }
    const images = await sheet.evaluate(() => Array.from(document.images, node =>
      node.hasAttribute('data-gc-print-mark') ? getComputedStyle(node).content.includes('data:image/png;base64,') :
        node.src.startsWith('data:image/') && node.naturalWidth > 0));
    if (n === 1) {
      // All marks on a large print run reuse the same data. Compare its
      // pixels with the conventional single-document logo at the same size.
      const mark = sheet.locator('img[data-gc-print-mark]').first();
      assert.equal(await sheet.locator('img[data-gc-print-mark]').count(), expectedCount);
      const reused = await mark.screenshot();
      await mark.evaluate(async node => {
        const data = getComputedStyle(node).content.match(/data:image\/png;base64,[a-zA-Z0-9+/=]+/)[0];
        node.removeAttribute('data-gc-print-mark');
        node.src = data;
        await node.decode();
      });
      assert.ok(reused.equals(await mark.screenshot()), 'the mark must still render in print media');
    }
    assert.ok(images.length && images.every(Boolean), 'the logo must render without a network request');
    if (sheets && !apple) {
      const pdf = await sheet.pdf({ preferCSSPageSize: true, printBackground: true });
      assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length, sheets);
    }
    await sheet.close();
  }

  await page.click('[data-wv=receipts]');
  await page.fill('#warehouseSearch', 'B-123');
  await page.click('#gcReceiptLabelStudioBtn');
  await page.selectOption('#gcRlLabelPaper', 'thermal');
  await page.evaluate(() => { printQA.cancel = true; });
  await page.click('#gcRlPrintLabel');
  await preview(1, '.shipping-label', 3, 'GC-1005', 3);
  await page.waitForFunction(() => printQA.calls.includes('reset'));
  await page.evaluate(() => { printQA.cancel = false; });
  await page.selectOption('#gcRlReceiptPaper', 'a4');
  await page.click('#gcRlPrintReceipt');
  await preview(2, '.receipt', 1, 'B-123', 1);

  if (!await page.evaluate(() => typeof window.gcInvoicePrint === 'function'))
    await page.addScriptTag({ url: '/gc-staff-invoice-system-20261116.js' });
  await page.evaluate(data => {
    const button = document.createElement('button');
    button.id = 'testPrint';
    button.textContent = 'Print';
    button.style.cssText = 'position:fixed;left:4px;top:8px;z-index:2147483647';
    (document.querySelector('dialog[open]') || document.body).appendChild(button);
    button.onclick = () => {
      const w = window.open('', '_blank');
      w.document.write('<p>Preparing</p>');
      setTimeout(() => window.gcInvoicePrint(data, w), 25);
    };
  }, invoice);
  await page.click('#testPrint');
  await preview(3, '.gc-classic', 1, customer.name, 1);
  await page.evaluate(() => { document.querySelector('#testPrint').onclick = () => window.print(); });
  await page.click('#testPrint');
  await page.waitForFunction(() => printQA.after === 1);
  assert.deepEqual(await page.evaluate(() => [printQA.before, printQA.after, printQA.calls.at(-1)]), [1, 1, 'printPage']);
  await page.evaluate(() => {
    document.querySelector('#testPrint').onclick = () => {
      window.open('https://example.invalid/', '_blank', 'noopener');
      const w = window.open('', '_blank'), doc = w.document;
      doc.open();
      doc.write('<p>Hidden after sign out</p>');
      doc.close();
      dispatchEvent(new Event('pagehide'));
      w.print();
    };
  });
  await page.click('#testPrint');
  const report = await page.evaluate(() => {
    const { before, after, external, prints, errors, calls } = printQA;
    return { before, after, external, count: prints.length, errors, last: calls.at(-1) };
  });
  assert.deepEqual(report, { before: 1, after: 1, external: [['https://example.invalid/', '_blank', 'noopener']], count: 3, errors: [], last: 'printPage' });
  assert.deepEqual(errors, []);
  await context.close();
  console.log('PASS mobile label, receipt, invoice and page printing, cancellation and session change');
} finally {
  await browser.close();
}
