// Real Staff scripts, isolated auth, invoices and cash entries. No live writes.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';
import { staffProfile } from './harness/mock-supabase.mjs';

const browser = await launchStaffBrowser();
const invoices = Array.from({ length: 4 }, (_, i) => ({
  id: 'invoice-' + i, invoice_number: 'INV-2026-99' + i + (i === 3 ? 'A'.repeat(70) : ''),
  bill_to_name: 'کڕیاری تاقیکردنەوە', receipt_no: 'rec-' + i,
  shipment_id: '8000000a-0000-4100-8000-00000000abcdef', shipment_description: 'Accessories',
  currency: i === 1 ? 'IQD' : 'USD', subtotal: i === 1 ? 7440000 : 752.37,
  total: i === 1 ? 7440000 : 752.37, paid_total: i === 1 ? 7400000 : i === 2 ? 752.37 : 0,
  line_items: [{ description: 'Keyboard', quantity: 1, unit_price: i === 1 ? 7440000 : 752.37 }],
  due_at: '2026-12-24T21:00:00Z', status: i === 3 ? 'void' : 'issued'
}));
const ledger = { cash_entries: [], cash_balances: [] };
const finance = { transactions: [], summary: {}, company_costs: [], customers: [] };
let historyBroken = false, ledgerBroken = false;
const overrides = {
  'fn:logistics-control-plane': u => u.searchParams.get('kind') !== 'invoices'
    ? { items: [] } : historyBroken ? { ok: true } : { items: invoices },
  'fn:finance-control/': () => ledgerBroken ? finance : { ...finance, ...ledger },
  'fn:finance-control': () => ledgerBroken ? {} : ledger
};
const moneyRequests = seen => seen.filter(s => s.startsWith('GET ') && /kind=invoices|finance-control/.test(s));
try {
  const { context, page: p, seen, errors } = await staffPage(browser, { tab: 'analytics', overrides });
  p.setDefaultTimeout(8500);
  const tab = name => p.evaluate(tab => window.gcStaffLoadTab(tab), name);
  const panel = p.locator('#gcInvoiceHistoryPanel');
  const modal = p.locator('#gcInvoiceModal');
  const viewButtons = panel.locator('[data-gc-invoice-view]');
  const widthSet = [320, 360, 375, 390, 430, 600, 768, 900, 1024, 1280, 1366, 1440];
  const resize = width => p.setViewportSize({ width, height: width < 375 ? 568 : 844 });
  const fits = async (width, selector) => {
    const clipped = await p.locator(selector).evaluateAll(nodes => nodes
      .filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
      .map(el => [el.id || el.className || el.tagName, el.scrollWidth, el.clientWidth]));
    assert.deepEqual(clipped, [], 'Horizontal overflow at ' + width + 'px: ' + JSON.stringify(clipped));
  };
  assert.equal(await panel.count(), 0);
  assert.deepEqual(moneyRequests(seen), [], 'Analytics should not fetch invoice or ledger data');
  await tab('finance');
  await viewButtons.first().waitFor();
  await p.locator('#gcCashToggle').waitFor();
  assert.equal(moneyRequests(seen).length, 2, 'One finance snapshot and one invoice list per visit');
  assert.equal(await viewButtons.count(), 4);
  for (const width of widthSet) {
    await resize(width);
    await fits(width, 'html,#view,#gc-branch-cash-module,.gc-cash-head,#gcInvoiceHistoryPanel,#gcInvoiceHistoryPanel :is(.table-wrap,.toolbar,td,.actions)');
  }
  await resize(390);
  const filter = panel.locator('[data-gc-invoice-status]');
  const search = panel.locator('[data-gc-invoice-search]');
  await filter.selectOption('paid');
  assert.equal(await viewButtons.count(), 1);
  assert.equal(await viewButtons.getAttribute('data-gc-invoice-view'), 'invoice-2');
  await filter.selectOption('all');
  await search.fill('REC-1');
  assert.equal(await viewButtons.count(), 1);
  await viewButtons.focus();
  await p.keyboard.press('Enter');
  assert.match(await modal.innerText(), /40,000.00 IQD/);
  await p.keyboard.press('Escape');
  assert.ok(await viewButtons.evaluate(el => document.activeElement === el), 'Escape restores focus');
  await panel.locator('[data-gc-invoice-edit]').click();
  assert.equal(await modal.locator('[name=due_at]').inputValue(), '2026-12-25', 'Baghdad day matches the list');
  assert.equal(await modal.locator('#gcInvoiceTotal').innerText(), '7440000.00');
  assert.equal(await modal.locator('#gcInvoiceTotalIQD').count(), 0);
  for (const width of widthSet) {
    await resize(width);
    await fits(width, 'html,#gcInvoiceModal,.gc-invoice-modal-card,.gc-invoice-modal-body,.gc-invoice-modal-foot,.gc-invoice-totals,.gc-invoice-line');
    const save = await modal.locator('#gcSaveInvoice').boundingBox();
    assert.ok(save && save.y > 0 && save.y + save.height <= p.viewportSize().height + 1, 'Visible save at ' + width);
  }
  await p.keyboard.press('Escape');
  await resize(390);
  historyBroken = true;
  await panel.locator('[data-gc-invoice-refresh]').click();
  const retry = panel.locator('[data-gc-history-retry]');
  await retry.waitFor();
  await search.fill('');
  assert.equal(await viewButtons.count(), 0, 'Filters cannot restore stale rows on failure');
  historyBroken = false;
  await retry.click();
  await viewButtons.first().waitFor();
  assert.equal(await viewButtons.count(), 4);
  await tab('settings');
  await p.locator('#gcAvatarPanel').first().waitFor();
  await p.evaluate(() => Promise.all([window.gcStaffAvatarMount(), window.gcStaffAvatarMount()]));
  assert.equal(await p.locator('#gcAvatarPanel').count(), 1);
  assert.equal(await p.locator('#gc-branch-cash-module,#gcInvoiceHistoryPanel').count(), 0);
  const labels = selector => p.locator(selector).evaluateAll(controls =>
    controls.length > 0 && controls.every(el => el.labels?.length || el.hasAttribute('aria-label')));
  assert.ok(await labels('#view :is(#profileForm,#passwordForm) input:not([type=hidden])'));
  await tab('pricing');
  assert.ok(await labels('#calcForm :is(input,select)'));

  // Deliberately finish an earlier tab request after Alerts has already rendered.
  for (const [name, service, kind] of [
    ['finance', 'finance-control/'], ['pricing', 'operations-v4/', 'pricing'],
    ['customers', 'operations-v4/', 'customers'], ['overview', 'cargo-loads', 'loads'],
    ['activity', 'account-admin/', 'log'], ['settings', 'staff-ops-hub/', 'profile'],
    ['staff-chat', 'account-admin/', 'chat'], ['customer-chat', 'operations-v4/', 'chat'],
    ['excel-review', 'excel-import-control', 'batches']
  ]) {
    const match = url => url.pathname.endsWith('/' + service) && (!kind || url.searchParams.get(service==='cargo-loads' ? 'view' : 'kind') === kind);
    let release;
    const block = new Promise(resolve => { release = resolve; });
    const handler = async route => {
      if (route.request().method() === 'GET') await block;
      await route.fallback();
    };
    await p.route(match, handler);
    const started = p.waitForRequest(r => r.method() === 'GET' && match(new URL(r.url())));
    const pending = tab(name);
    try {
      await started;
      await tab('alerts');
      await p.locator('.gc-staff-dubai-alert-center').waitFor();
    } finally {
      release();
      await pending;
      await p.unroute(match, handler);
    }
    assert.equal(await p.locator('.gc-staff-dubai-alert-center').count(), 1, 'Stale ' + name);
    assert.equal(await p.locator('#gc-branch-cash-module,#gcInvoiceHistoryPanel').count(), 0);
  }
  ledgerBroken = true;
  await tab('finance');
  const cashRetry = p.locator('[data-cash-retry]');
  await cashRetry.waitFor();
  ledgerBroken = false;
  await cashRetry.click();
  await p.locator('#gcCashToggle').click();
  await p.locator('#gcCashForm').waitFor();
  assert.equal(await p.locator('#gc-branch-cash-module').count(), 1);
  assert.deepEqual(errors, []);
  await context.close();
  for (const role of ['finance', 'accountant']) {
    const scope = await staffPage(browser, { tab: 'finance', overrides: {
      ...overrides, 'fn:staff-auth-verify': { authorized: true, staff: { ...staffProfile(), role } }
    } });
    await scope.page.locator('#financeSearch').waitFor();
    if (role === 'accountant') await scope.page.locator('[data-gc-invoice-view]').first().waitFor();
    assert.equal(await scope.page.locator('#gcInvoiceHistoryPanel').count(), role === 'accountant' ? 1 : 0);
    assert.equal(moneyRequests(scope.seen).filter(s => s.includes('kind=invoices')).length, role === 'accountant' ? 1 : 0);
    assert.equal(await scope.page.locator('[data-gc-invoice-fix]').count(), 0);
    assert.deepEqual(scope.errors, []);
    await scope.context.close();
  }
  // The error and recovery paths must follow Settings as well.
  let unavailable=true;
  const failure=await staffPage(browser,{
    tab:'finance',width:320,overrides:{
      'fn:staff-auth-verify':{authorized:true,staff:{...staffProfile(),settings:{locale:'ar'}}},
      'fn:finance-control/':()=>unavailable?{}:{...finance,...ledger},
      'fn:staff-ops-hub/':{},'fn:staff-ops-hub':{},
    },
  });
  const financeRetry=failure.page.locator('#view [data-retry]');
  await financeRetry.waitFor({timeout:10000});
  assert.equal(await financeRetry.innerText(),'إعادة المحاولة');
  assert.equal(await failure.page.locator('#view :is(.gc-fin-languages,[data-fin-lang],[data-site-lang])').count(),0);
  await failure.page.locator('[data-site-lang]:visible').selectOption('en');
  // English may load its messages first (scripts/locale-split.mjs).
  await failure.page.waitForFunction(() => window.GCLocale.lang === 'en');
  assert.equal(await financeRetry.innerText(),'Retry');
  unavailable=false;
  await financeRetry.click();
  await failure.page.locator('#financeTop').waitFor();
  assert.equal(await failure.page.locator('#view').getAttribute('lang'),'en');
  assert.equal(await failure.page.locator('#view :is(.gc-fin-languages,[data-fin-lang],[data-site-lang])').count(),0);
  assert.deepEqual(failure.errors,[]);
  await failure.context.close();
  console.log('Staff finance passed at twelve widths, including retry, role, focus and nine out-of-order tab checks.');
} finally {
  await browser.close();
}
