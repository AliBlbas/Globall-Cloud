// Uses the production bundle with synthetic customers. All payment requests
// are answered in memory. The network guard allows only site assets over GET.
import assert from 'node:assert/strict';
import { launchStaffBrowser, onlySiteGet } from './harness/staff-page.mjs';
import { customerPayload, installMocks, seedSession } from './harness/mock-supabase.mjs';

const browser = await launchStaffBrowser();
const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
try {
  const context = await browser.newContext({
    baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    serviceWorkers: 'block', reducedMotion: 'reduce', timezoneId: 'Asia/Baghdad',
  });
  await context.route('**/*', onlySiteGet(baseURL));
  await context.routeWebSocket('**/*', () => {});
  await seedSession(context, 'customer');
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const payload = customerPayload();
  const [partial, issued] = payload.invoices;
  const paid = { ...issued, id: 'dinars', currency: 'IQD', total: 1300000, paid_total: 1300000, status: 'paid' };
  const large = { ...paid, invoice_number: 'INV-' + '0123456789'.repeat(5), id: 'big', status: 'issued', total: 125689000, paid_total: 0 };
  const iqPartial = { ...partial, id: 'dinars-partial', currency: 'IQD', total: 1240, paid_total: 600 };
  const iqIssued = { ...issued, id: 'dinars-issued', currency: 'IQD' };
  const draft = { ...large, id: 'draft', status: 'draft' };
  const voided = { ...large, id: 'void', status: 'void' };
  const credit = { ...issued, id: 'credit', status: 'paid', total: 4, paid_total: 9 };
  partial.receipt_no = 'RCP-844';
  partial.line_items = [{ description: '<strong>Test & Co</strong>', quantity: 2, unit_price: 620, amount: 1240 }];
  payload.invoices = [partial, issued, large, paid, draft, voided, credit];
  payload.cargo_account = { billed_usd: 125, paid_usd: 140, due_usd: -15, unpriced_lines: 1,
    payments: [{ amount: 140, currency: 'USD', received_on: '2026-12-05', method: 'cash' }] };
  payload.customer_transactions = [{ type: 'customer_payment', amount_usd: 12, reference: 'REF-' + '9'.repeat(70) }];
  await installMocks(page, { role: 'customer', overrides: { 'fn:customer-self': () => payload } });
  const calls = [];
  let lose = '';
  let hold, mismatch = false, providers = { qicard: true, fib: true };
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
    if (action === lose) {
      lose = '';
      return route.fulfill({status:503,headers:{'access-control-allow-origin':'*'},json:{error:'Temporary failure'}});
    }
    if (hold?.action === action) {
      const held = hold;
      hold = null;
      held.signal();
      await held.until;
    }
    const invoice = mismatch ? iqIssued : payload.invoices.find(inv => inv.id === id);
    const session = { id: 'local-session', invoice_id: iqPartial.id, provider: 'fib', amount: 100, currency: 'IQD',
      readable_code: 'TEST-CODE', checkout_url: 'https://example.invalid/checkout',
      expires_at: new Date(Date.now() - 60000).toISOString(), status: action === 'cancel' ? 'cancelled' : 'pending' };
    return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: body ? { session } : { invoice, providers } });
  });
  await page.goto('/#finance');
  const rows = page.locator('#invoiceList article');
  const finance = page.locator('[data-view=finance]');
  const clickInvoice = id => page.locator('#invoiceList [data-pay-invoice="' + id + '"]').click();
  const close = () => page.locator('#payDialog [value=close]').click();
  await rows.first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  assert.equal(await rows.count(), 7);
  assert.deepEqual(await page.locator('#invoiceList [data-pay-invoice]').evaluateAll(nodes => nodes.map(n => n.dataset.payInvoice)), ['big']);
  assert.equal(await page.locator('#finBilled [data-fin-bill-total] bdi').textContent(), '3,394 USD · 126,989,000 IQD');
  assert.equal(await page.locator('#finPaid [data-fin-bill-total] bdi').textContent(), '609 USD · 1,300,000 IQD');
  assert.deepEqual(await rows.first().locator('bdi').allTextContents(), ['1,240 USD', '640 USD']);
  assert.equal(await page.locator('#finDue [data-fin-bill-total] bdi').textContent(), '2,790 USD · 125,689,000 IQD');
  const normalSpacing = selector => page.locator(selector).evaluateAll(labels => labels.length > 0 &&
    labels.every(el => (parseFloat(getComputedStyle(el).letterSpacing) || 0) === 0));
  assert.ok(await normalSpacing('.fin-sources small'), 'Finance headings use natural spacing');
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
      assert.ok(await finance.locator('#finExport button').evaluateAll(buttons=>buttons.length===4 &&
        buttons.every(b=>b.offsetHeight>=44 && b.scrollWidth<=b.clientWidth+1) &&
        buttons.at(-1).querySelector('bdi')?.getClientRects().length===1), 'whole PDF label at '+width);
      assert.ok(await finance.locator('[data-fin-load-total]').evaluateAll(groups=>groups.length===3 && groups.every(group=>{
        const label=group.querySelector('small'), amount=group.querySelector('bdi');
        return label && amount && amount.getBoundingClientRect().top >= label.getBoundingClientRect().bottom;
      })), 'Charge labels stay above the amount for mixed accounts');
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const switchSiteLanguage = lang => page.locator('[data-site-lang]:visible').selectOption(lang);
  for (const [lang, title, partialLabel, direction] of [
    ['en', 'Payments and invoices', 'Partially paid', 'ltr'], ['ar', 'المدفوعات والفواتير', 'مدفوعة جزئياً', 'rtl'], ['ckb', 'پارە و پسووڵە', 'بەشێکی دراوە', 'rtl'],
  ]) {
    await switchSiteLanguage(lang);
    assert.equal(await finance.locator('[data-fin-lang],[data-site-lang],#finLanguages').count(),0);
    assert.equal(await finance.getAttribute('dir'), direction);
    assert.equal(await finance.getAttribute('lang'), lang);
    assert.equal(await page.locator('#viewTitle').textContent(), title);
    assert.equal(await rows.first().locator('.pill').textContent(), partialLabel);
    await page.locator('#finFilter').selectOption('inactive');
    assert.equal(await rows.count(), 2);
    assert.equal(await page.locator('#invoiceList [data-pay-invoice]').count(), 0);
    await page.locator('#finFilter').selectOption('due');
    assert.equal(await rows.count(), 3);
    await page.locator('#finSearch').fill('ignore this search');
    await page.locator('#finFilter').selectOption('paid');
    await page.locator('[data-fin-go=due]').click();
    assert.equal(await rows.count(),3);
    assert.equal(await page.locator('#finSearch').inputValue(),'');
    assert.equal(await page.locator('#finFilter').inputValue(),'due');
    assert.equal(await page.locator('[data-fin-go=due] bdi').textContent(),'3');
    await page.locator('[data-fin-go=loads]').click();
    assert.ok(await page.locator('#finCargo').evaluate(el=>el===document.activeElement));
    await page.locator('[data-fin-go=receipts]').click();
    assert.equal(await page.locator('#finCargo .cargo-payments[open]').count(),1);
    assert.ok(await page.locator('#finCargo summary').evaluate(el=>el===document.activeElement));
    assert.deepEqual(calls,[], 'account shortcuts never start a payment');
    await page.locator('#finCargo summary').click();
    await page.locator('#finSearch').fill(lang==='ar' ? 'RCP ٨٤٤' : lang==='ckb' ? 'rcp‑۸۴۴' : 'rcp-844');
    assert.equal(await rows.count(), 1);
    await rows.first().locator('.fin-link').click();
    assert.equal(await page.locator('#finDetail').getAttribute('dir'), direction);
    assert.equal(await page.locator('#finDetail .fin-lines .row-item > strong').textContent(), '<strong>Test & Co</strong>');
    assert.equal(await page.locator('#finDetail .fin-lines strong strong').count(), 0);
    assert.equal(await page.locator('#finDetail .fin-breakdown dd').last().textContent(), '640 USD');
    assert.equal(await page.locator('#finDetail [data-pay-invoice]').count(), 0);
    await page.locator('#finDetail [value=close]').click();
    await page.locator('#finSearch').fill('not-a-receipt');
    await page.locator('[data-fin-clear]').click();
    assert.equal(await rows.count(), 7);
    assert.ok((await page.locator('#finDue .is-clear').textContent()).includes('15'));
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(await finance.evaluate(f => [...f.querySelectorAll('.kpi, .table-row, button, .row-item, .kpi strong span, .card')].every(n => n.clientWidth === 0 || n.scrollWidth <= n.clientWidth + 1) && document.documentElement.scrollWidth <= innerWidth), lang + ' ' + width);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#finFilter').selectOption('due');
  await page.locator('#finSearch').fill('844');
  await switchSiteLanguage('en');
  assert.equal(await rows.count(), 1);
  assert.equal(await page.locator('#finFilter').inputValue(), 'due');
  assert.equal(await page.locator('#finSearch').inputValue(), '844');
  // Only local-currency invoices can enter real QiCard/FIB checkout.
  payload.invoices = [iqPartial, iqIssued];
  await page.reload();
  await page.locator('[data-pay-invoice="dinars-issued"]').waitFor();
  assert.equal(await finance.getAttribute('lang'), 'en', 'customer choice persists on refresh');
  await switchSiteLanguage('ar');
  // Invoice A must not replace B if it returns later.
  const delayed = pause(iqPartial.id);
  await clickInvoice(iqPartial.id);
  await delayed.started;
  await close();
  await clickInvoice(iqIssued.id);
  await page.locator('#payForm').waitFor();
  const older = waitFor(iqPartial.id);
  delayed.resume();
  await (await older).finished();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.deepEqual(await page.locator('#payBody dd').allTextContents(), [iqIssued.invoice_number, '2,150 IQD']);
  await close();
  mismatch = true;
  await clickInvoice(iqPartial.id);
  await page.locator('#payBody .banner.warn').waitFor();
  assert.equal(await page.locator('#payForm').count(), 0);
  await close();
  mismatch = false;
  for (providers of [undefined, { qicard: false, fib: false }, { qicard: false, fib: 'false' }]) {
    await clickInvoice(iqPartial.id);
    await page.locator('#payBody .banner.warn').waitFor();
    assert.equal(await page.locator('#payForm').count(), 0);
    await close();
  }
  providers = { qicard: false, fib: true };
  await clickInvoice(iqPartial.id);
  await page.locator('#payForm').waitFor();
  assert.equal(await page.locator('[data-provider=qicard]').count(), 0);
  assert.equal(await page.locator('[data-provider=fib]').getAttribute('aria-pressed'), 'true');
  await close();
  providers = { qicard: true, fib: true };
  lose = iqPartial.id;
  await clickInvoice(iqPartial.id);
  const recheck=page.locator('[data-recheck-invoice]');
  await recheck.waitFor();
  assert.equal((await recheck.innerText()).trim(),'أعد التحقق من الفاتورة');
  assert.equal(await page.locator('#paySubmit').count(),0);
  if(process.env.GC_SHOTS)await page.screenshot({path:process.env.GC_SHOTS+'/check-invoice.png'});
  await recheck.click();
  await page.locator('#payForm').waitFor();
  assert.equal(calls.length,0,'checking an invoice cannot start a payment');
  assert.equal(await page.locator('#payDialog').getAttribute('lang'), 'ar');
  assert.equal(await page.locator('#payTitle').textContent(), 'دفع الفاتورة');
  await page.locator('#payAmount').fill('0.009');
  await page.locator('#paySubmit').click();
  await page.locator('#payMsg.is-error').waitFor();
  assert.equal(calls.length, 0);
  await page.locator('#payAmount').fill('641');
  await page.locator('#paySubmit').click();
  await page.locator('#payMsg.is-error').waitFor();
  assert.equal(calls.length, 0);
  await page.locator('[data-provider=fib]').click();
  await page.locator('#payAmount').fill('100');
  lose='create';
  await page.locator('#paySubmit').click();
  await page.locator('#payMsg.is-error').waitFor();
  await page.locator('#paySubmit:enabled').waitFor();
  assert.equal(calls.length,1);
  assert.equal(await page.locator('[data-pay-refresh]').count(),0,'uncertain is not a confirmed session');
  const first=calls.shift();
  const creating = pause('create');
  await page.locator('#paySubmit').click();
  await creating.started;
  assert.ok(await page.locator('#paySubmit').isDisabled());
  assert.ok(await page.locator('[data-provider=qicard]').isDisabled());
  assert.ok(await page.locator('#payAmount').isDisabled());
  assert.equal(calls[0].data.invoice_id, iqPartial.id);
  assert.equal(calls[0].data.provider, 'fib');
  assert.ok(calls[0].key && calls[0].data.idempotency_key === calls[0].key);
  assert.deepEqual(calls[0],first,'manual recovery after an uncertain response keeps the original payment key');
  creating.resume();
  await page.locator('[data-pay-refresh]').waitFor();
  assert.equal(await page.locator('#payBody a').count(), 0);
  assert.ok(!(await page.locator('#payBody').textContent()).includes('TEST-CODE'));
  assert.ok(await page.locator('#payBody .banner.warn').isVisible());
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
  assert.equal(await page.locator('#payBody .pill').textContent(), 'أُلغيت');
  await close();
  for (const [invoices, due] of [[[paid], '0 IQD'], [[{ ...paid, currency: 'USD' }, paid], '0 USD · 0 IQD'], [[], '—']]) {
    payload.invoices = invoices;
    payload.cargo_account = null;
    await page.reload();
    await page.waitForFunction(expected => document.getElementById('finDue').textContent === expected &&
      document.querySelector('#invoiceList article, #invoiceList .empty'), due);
    assert.equal(await page.locator('#kpiDue').textContent(), 'لا شيء مستحق', 'the home page says it in words');
    assert.equal(await page.locator('#invoiceList [data-pay-invoice]').count(), 0);
  }
  // A confirmed empty cargo account, an unavailable one and an open invoice
  // are independent. Do not treat a failed read as a customer with no debt.
  payload.cargo_account_unavailable = true;
  await page.setViewportSize({ width:320, height:844 });
  await page.reload();
  const cargoRetry = page.locator('#finCargo [data-cargo-retry]');
  await cargoRetry.waitFor();
  for (const [lang, message, retry] of [
    ['ckb','باڵانسی بار بەردەست نییە','دووبارە هەوڵ بدەوە'],
    ['ar','رصيد الشحن غير متاح','إعادة المحاولة'],
    ['en','Cargo balance unavailable','Retry']
  ]) {
    await switchSiteLanguage(lang);
    assert.equal(await page.textContent('#kpiDue'), message);
    assert.equal(await page.textContent('#finCargo [role=status]'), message);
    assert.equal(await cargoRetry.innerText(), retry);
    assert.equal(await page.locator('#finCargo .is-clear, #kpiDue .is-clear').count(), 0);
    assert.ok(await page.locator('#finCargo').evaluate(card => card.scrollWidth <= card.clientWidth+1));
  }
  payload.invoices = [iqPartial];
  await cargoRetry.click();
  await page.waitForFunction(() => document.querySelector('#kpiDue').textContent.includes('640'));
  assert.match(await page.textContent('#kpiDue'), /Invoices.*640.*Cargo balance unavailable/);
  assert.equal(await page.locator('#finCargo [data-cargo-retry]').count(), 1);
  payload.cargo_account_unavailable = false;
  payload.invoices = [];
  payload.cargo_account = { billed_usd:80, paid_usd:64, due_usd:null, payments:[] };
  await cargoRetry.click();
  await page.waitForFunction(() => document.querySelector('#kpiDue').textContent === 'Cargo balance unavailable');
  payload.cargo_account.due_usd = 16;
  payload.cargo_account.payment_count = 64;
  payload.cargo_account.payments = Array.from({length:60}, (_,i) => ({
    id:'receipt-'+i, amount:i===59 ? 1500.25 : 1, amount_usd:1, currency:i===59?'IQD':'USD',
    received_on:i===59?'2026-12-01':'2026-12-05', method:i===59?'transfer':'cash', load_code:'AIR-'+(i+100)
  }));
  await cargoRetry.click();
  const recent = page.locator('#finCargo .cargo-payments summary');
  await recent.waitFor();
  assert.match(await page.textContent('#kpiDue'), /16/);
  assert.match(await recent.innerText(), /Most recent payments.*60\s*\/\s*64/);
  assert.equal(await page.locator('#finCargo .cargo-payments li').count(), 60);
  await page.locator('[data-fin-go=receipts]').click();
  const receiptRows=page.locator('#finCargo .cargo-payments li:visible'), find=page.locator('[data-receipt-search]');
  assert.equal(await receiptRows.count(),8);
  await page.locator('[data-receipt-next]').click();
  assert.match(await receiptRows.first().innerText(),/AIR-108/);
  await page.locator('[data-receipt-prev]').click();
  assert.match(await receiptRows.first().innerText(),/AIR-100/);
  for (const [lang,query,label] of [['ar','air ١٥٩','البحث في أحدث الإيصالات'],['ckb','۱٬۵۰۰','گەڕان لە دوایین وەسڵەکان'],['en','2026-12-01','Search recent receipts']]) {
    await switchSiteLanguage(lang);
    await page.setViewportSize({width:320,height:760});
    assert.match(await find.locator('..').innerText(),new RegExp(label));
    await find.fill(query);
    assert.equal(await receiptRows.count(),1);
    assert.equal(await receiptRows.locator('button[data-fin-pdf=cargo_receipt]').getAttribute('data-record'),'receipt-59');
    assert.ok((await receiptRows.textContent()).includes('1,500.25 IQD'));
    assert.match(await page.textContent('#kpiDue'),/16/);
    assert.ok(await page.locator('.fin-receipt-tools').evaluate(node => node.scrollWidth<=node.clientWidth+1));
  }
  await find.fill('no such receipt');
  assert.match(await page.locator('[data-receipt-range]').innerText(),/No matching receipts/);
  assert.equal(await receiptRows.count(),0);
  await page.locator('[data-receipt-clear]').click();
  assert.equal(await receiptRows.count(),8);
  assert.equal(await find.inputValue(),'');
  assert.ok(await find.evaluate(el=>el===document.activeElement));
  console.log('Receipt pages and mixed digit search find late PDF records without changing the balance.');
  assert.equal(await cargoRetry.count(), 0);
  // A priced load with no traditional invoices or receipts is still the
  // customer's real balance. The first card, home, details and PDF agree.
  payload.invoices = [];
  payload.payments = [];
  payload.customer_transactions = [];
  payload.ledger = [];
  const one = {...payload.cargo_lines[0],id:'item-pricing',load_code:'SEA-19',load_id:'load-pricing',
    amount_usd:7.35,amount_iqd:12348,item_type:'<i>Single test item</i>',stage:'erbil'};
  payload.cargo_lines = [one];
  payload.cargo_account = {lines:1,unpriced_lines:0,billed_usd:7.35,paid_usd:0,due_usd:7.35,payment_count:0,payments:[]};
  await page.reload();
  await page.locator('#finCargo .fin-load').waitFor();
  for (const [lang,title] of [['ckb','کۆی کرێ'],['ar','إجمالي الرسوم'],['en','Total charges']]) {
    await switchSiteLanguage(lang);
    assert.equal(await page.locator('.kpi:has(#finBilled) .kpi-label').innerText(),title);
    for (const width of [320,390,768,1280]) {
      await page.setViewportSize({width,height:844});
      assert.deepEqual(await page.locator('#finDue,#finBilled,#finPaid').allTextContents(),['$7.35','$7.35','$0']);
      assert.equal(await page.textContent('#kpiDue'),'$7.35');
      assert.equal(await page.locator('#finCargo .fin-load bdi i').count(),0);
      assert.equal(await page.locator('#invoiceList:visible,#ledgerList:visible,#paymentList:visible,#finCount:visible').count(),0);
      assert.equal(await page.locator('#finExport [data-fin-pdf="statement"]:visible').count(),1);
      assert.ok(await finance.evaluate(f => [...f.querySelectorAll('.kpi,.fin-load,.card,bdi')].every(n => n.clientWidth===0 || n.scrollWidth<=n.clientWidth+1)));
    }
  }
  await page.locator('#finCargo .fin-load').click();
  await page.locator('[data-view=load]:visible').waitFor();
  assert.match(await page.locator('#loadBody').innerText(),/SEA-19/);
  await page.goBack();
  await page.locator('[data-view=finance]:visible').waitFor();
  assert.equal(await page.textContent('#finDue'),'$7.35');
  // A temporary loss of load detail cannot turn a verified account into
  // an empty state or remove its charges. A retry opens the original details.
  const shipmentLists = [payload.shipments,payload.warehouse_receipts];
  payload.shipments = [];
  payload.warehouse_receipts = [];
  payload.cargo_lines = [];
  payload.cargo_lines_unavailable = true;
  await page.reload();
  await page.locator('#finCargo [data-load-retry]').waitFor();
  assert.equal(await page.textContent('#finDue'),'$7.35');
  assert.equal(await page.locator('#homeLoads [data-load-retry]').count(),1);
  await page.evaluate(()=>{location.hash='#shipments';});
  await page.locator('#shipmentList [data-load-retry]').waitFor();
  assert.doesNotMatch(await page.locator('#shipmentList').innerText(),/You have no shipments/);
  payload.cargo_lines = [one];
  payload.cargo_lines_unavailable = false;
  await page.locator('#shipmentList [data-load-retry]').click();
  await page.locator('#shipmentList .load-card').filter({hasText:'SEA-19'}).waitFor();
  assert.equal(await page.locator('#shipmentList [data-load-retry]').count(),0);
  [payload.shipments,payload.warehouse_receipts] = shipmentLists;
  await page.evaluate(()=>{location.hash='#finance';});
  await page.locator('[data-view=finance]:visible').waitFor();
  payload.cargo_lines = [{...one,amount_usd:null}];
  payload.cargo_account = {lines:1,unpriced_lines:1,billed_usd:0,paid_usd:0,due_usd:0,payments:[]};
  await page.reload();
  await page.locator('#finDue .fin-pending').waitFor();
  assert.ok(await normalSpacing('.fin-pending'), 'Awaiting-price text uses natural spacing');
  assert.ok(!/\$0|Nothing due/.test(await page.textContent('#finDue')));
  assert.equal(await page.locator('[data-fin-go]').count(),0,'no shortcut to a missing section');
  assert.equal(await page.locator('#finCargo .fin-unpriced:visible').count(),1);
  payload.cargo_account = {lines:200,unpriced_lines:1,billed_usd:12,paid_usd:18,due_usd:-6,payments:[]};
  await page.reload();
  await page.locator('#finDue .is-clear').waitFor();
  assert.equal(await page.textContent('#finDue'),'$6');
  assert.ok(await page.locator('#finCargo .fin-load-list .fine').count());
  payload.cargo_lines=[];
  payload.cargo_account={lines:0,unpriced_lines:0,billed_usd:0,paid_usd:1.5,due_usd:-1.5,payment_count:1,payments:[
    {id:'early',currency:'USD',amount:1.5,amount_usd:1.5,method:'transfer',received_on:'2026-12-12'}
  ]};
  await page.reload();
  await page.locator('#finDue .is-clear').waitFor();
  assert.equal(await page.textContent('#finDue'),'$1.50');
  assert.equal(await page.textContent('#finPaid'),'$1.50');
  assert.equal(await page.locator('#finCargo .fin-load-list').count(),0);
  assert.equal(await page.locator('#finCargo [data-fin-pdf]').count(),1);
  assert.deepEqual(await page.locator('[data-fin-go]').evaluateAll(nodes=>nodes.map(x=>x.dataset.finGo)),['receipts']);
  assert.match(await page.locator('#kpiDue').textContent(),/\$1\.50/);
  assert.deepEqual(calls.map(c => c.action), ['create', 'status', 'cancel']);
  assert.deepEqual(errors, []);
  console.log('Customer finance passed for all three languages, both themes, invoice filters, credit, voids, currency rules, print details and checkout races.');
} finally {
  await browser.close();
}
