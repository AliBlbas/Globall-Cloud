// Uses the production bundle with synthetic customers. All payment requests
// are answered in memory. The network guard allows only site assets over GET.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { customerPayload, installMocks, seedSession } from './harness/mock-supabase.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
try {
  const context = await browser.newContext({
    baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    serviceWorkers: 'block', reducedMotion: 'reduce', timezoneId: 'Asia/Baghdad',
  });
  await context.route('**/*', route => {
    const request = route.request();
    return request.method() === 'GET' && new URL(request.url()).origin === baseURL
      ? route.continue() : route.abort();
  });
  await context.routeWebSocket('**/*', () => {});
  await seedSession(context, 'customer');
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const payload = customerPayload();
  const [partial, issued] = payload.invoices;
  const paid = { ...issued, id: 'dinars', currency: 'IQD', total: 1300000, paid_total: 1300000, status: 'paid' };
  const large = { ...paid, invoice_number: 'INV-' + '0123456789'.repeat(5), id: 'big', status: 'issued', total: 125689000, paid_total: 0 };
  payload.invoices = [partial, issued, large, paid];
  payload.customer_transactions = [{ type: 'customer_payment', amount_usd: 12, reference: 'REF-' + '9'.repeat(70) }];
  await installMocks(page, { role: 'customer', overrides: { 'fn:customer-self': () => payload } });
  const calls = [];
  let hold, mismatch = false;
  const waitFor = action => page.waitForResponse(response => {
    const request = response.request();
    if (!request.url().includes('/functions/v1/payment-checkout')) return false;
    if (request.method() === 'GET') return new URL(request.url()).searchParams.get('invoice_id') === action;
    return request.method() === 'POST' && request.postDataJSON().action === action;
  });
  const pause = action => {
    let resume, signal;
    const started = new Promise(resolve => { signal = resolve; });
    const until = new Promise(resolve => { resume = resolve; });
    hold = { action, signal, until };
    return { started, resume };
  };
  await page.route('**/functions/v1/payment-checkout*', async route => {
    const request = route.request();
    if (request.method() === 'OPTIONS') return route.fallback();
    const id = new URL(request.url()).searchParams.get('invoice_id');
    const body = request.method() === 'POST' ? request.postDataJSON() : null;
    const action = body?.action || id;
    if (body) calls.push({ ...body, key: request.headers()['x-idempotency-key'] });
    if (hold?.action === action) {
      const held = hold;
      hold = null;
      held.signal();
      await held.until;
    }
    const invoice = mismatch ? issued : payload.invoices.find(inv => inv.id === id);
    const session = { id: 'local-session', provider: 'fib', amount: 100, currency: 'USD',
      status: action === 'cancel' ? 'cancelled' : 'pending' };
    return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: body ? { session } : { invoice } });
  });
  await page.goto('/#finance');
  const rows = page.locator('#invoiceList article');
  const clickInvoice = id => page.locator('#invoiceList [data-pay-invoice="' + id + '"]').click();
  const close = () => page.locator('#payDialog [value=close]').click();
  await rows.first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await rows.count(), 4);
  assert.equal(await page.locator('#invoiceList [data-pay-invoice]').count(), 3);
  assert.deepEqual(await rows.first().locator('bdi').allTextContents(), ['1,240 USD', '640 USD']);
  assert.equal(await page.locator('#finDue').innerText(), '2,790 USD · 125,689,000 IQD');
  for (const theme of ['light', 'dark']) {
    if (await page.locator('html').getAttribute('data-theme') !== theme) await page.locator('[data-theme-toggle]').click();
    for (const width of [320, 375, 390, 430, 760, 761, 768, 1024, 1025, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      const layout = await page.evaluate(() => {
        const finance = document.querySelector('[data-view=finance]');
        const overflow = [...finance.querySelectorAll('.card, .kpi, .table-row, .table-row > span, bdi, .invoice-ref strong, .row-item, .meta')]
          .filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1).map(el => [el.className || el.tagName, el.clientWidth, el.scrollWidth, getComputedStyle(el).fontSize]);
        const isolated = [...finance.querySelectorAll('.num bdi')].every(el => getComputedStyle(el).direction === 'ltr');
        const controls = [...finance.querySelectorAll('[data-pay-invoice]')].every(el => el.offsetHeight >= 44);
        return [document.documentElement.scrollWidth - innerWidth, overflow, isolated, controls];
      });
      assert.deepEqual(layout, [0, [], true, true], theme + ' ' + width);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  // Invoice A must not replace B if it returns later.
  const delayed = pause(partial.id);
  await clickInvoice(partial.id);
  await delayed.started;
  await close();
  await clickInvoice(issued.id);
  await page.locator('#payForm').waitFor();
  const older = waitFor(partial.id);
  delayed.resume();
  await (await older).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.deepEqual(await page.locator('#payBody dd').allTextContents(), [issued.invoice_number, '2,150 USD']);
  await close();
  mismatch = true;
  await clickInvoice(partial.id);
  await page.locator('#payBody .banner.warn').waitFor();
  assert.equal(await page.locator('#payForm').count(), 0);
  await close();
  mismatch = false;
  await clickInvoice(partial.id);
  await page.locator('#payForm').waitFor();
  await page.locator('#payAmount').fill('641');
  await page.locator('#paySubmit').click();
  await page.locator('#payMsg.is-error').waitFor();
  assert.equal(calls.length, 0);
  await page.locator('[data-provider=fib]').click();
  await page.locator('#payAmount').fill('100');
  const creating = pause('create');
  await page.locator('#paySubmit').click();
  await creating.started;
  assert.ok(await page.locator('#paySubmit').isDisabled());
  assert.ok(await page.locator('[data-provider=qicard]').isDisabled());
  assert.equal(calls[0].data.invoice_id, partial.id);
  assert.equal(calls[0].data.provider, 'fib');
  assert.ok(calls[0].key && calls[0].data.idempotency_key === calls[0].key);
  creating.resume();
  await page.locator('[data-pay-refresh]').waitFor();
  const checking = pause('status');
  await page.locator('[data-pay-refresh]').click();
  await checking.started;
  page.once('dialog', dialog => dialog.accept());
  await page.locator('[data-pay-cancel]').click();
  await page.locator('[data-pay-cancel]:disabled').waitFor();
  const lateStatus = waitFor('status');
  checking.resume();
  await (await lateStatus).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.ok(await page.locator('[data-pay-refresh]').isDisabled());
  assert.deepEqual(calls.map(c => c.action), ['create', 'status', 'cancel']);
  await close();
  for (const [invoices, due] of [[[paid], '0 IQD'], [[{ ...paid, currency: 'USD' }, paid], '0 USD · 0 IQD'], [[], '—']]) {
    payload.invoices = invoices;
    await page.reload();
    await page.waitForFunction(expected => document.getElementById('finDue').textContent === expected &&
      document.querySelector('#invoiceList article, #invoiceList .empty'), due);
    assert.equal(await page.locator('#kpiDue').textContent(), due);
    assert.equal(await page.locator('#invoiceList [data-pay-invoice]').count(), 0);
  }
  assert.deepEqual(errors, []);
  console.log('Customer finance passed at ten widths in both themes, including IQD, USD, empty, paid and out-of-order checkout fixtures.');
} finally {
  await browser.close();
}
