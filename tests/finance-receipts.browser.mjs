// Exercise the built staff UI with local account data. Reject all writes at
// the fixture boundary so credit, legacy flags and rounding never reach a DB.
import assert from 'node:assert/strict';
import { launchStaffBrowser, setSiteLanguage, staffPage } from './harness/staff-page.mjs';

const browser = await launchStaffBrowser();
try {
  const {page,errors} = await staffPage(browser, {tab:'loads-dubai',width:390});
  const posts = [];
  await page.route('**/functions/v1/cargo-loads*', async route => {
    if (route.request().method() !== 'POST') return route.fallback();
    posts.push(route.request().postDataJSON());
    return route.fulfill({status:409,json:{code:'period_locked',error:'Closed'},headers:{'access-control-allow-origin':'*'}});
  });
  page.setDefaultTimeout(9500);
  await page.waitForFunction(() => window.gcCargoKit?.state.can?.rates && window.gcCargoOps?.account);
  const customer = {key:'payment-fixture',gc_code:'GC-1010',name:'Receipt fixture'};
  const balance = {billed_usd:24,paid_usd:8,payments:1,due_usd:16};
  const line = {load_id:'one',load_code:'L-01',boxes:1,weight_kg:2,rate_usd_per_kg:12,amount_usd:24,item_type:'Goods',payment_status:'partial',fx_iqd_per_usd:1400};
  const unpriced = {...line,load_id:'two',load_code:'L-02',rate_usd_per_kg:null,amount_usd:0,item_type:'Waiting',payment_status:'unpaid'};
  const missing = {...unpriced,rate_usd_per_kg:10,billing_unit:'cbm',cbm:null,item_type:'Volume'};
  const free = {...line,rate_usd_per_kg:0,amount_usd:0,item_type:'Free'};
  const show = (lines,b=balance,rate=1500,receipt={}) => page.evaluate(a=>window.gcCargoOps.account(a.customer.key,a),{
    customer,lines,balance:b,fx_iqd_per_usd:rate,payments:b.payments ? [
      {id:'test',amount:b.paid_usd,amount_usd:b.paid_usd,currency:'USD',method:'cash',received_on:'2026-12-20',...receipt}
    ] : []
  });
  const print = async (id='') => {
    await page.locator('[data-inv-load]').selectOption(id);
    return page.evaluate(() => {
      window.print=()=>window.dispatchEvent(new Event('afterprint'));
      document.querySelector('[data-print]').click();
      const sheet=document.getElementById('gcoPrintSheet');
      return {body:sheet.querySelector('table tbody').textContent,
        count:sheet.querySelectorAll('.gco-inv > table > tbody > tr').length,
        receipts:Array.from(sheet.querySelectorAll('.gco-inv-pay tr'),r=>Array.from(r.cells,c=>c.textContent)),
        summary:sheet.querySelector('.gco-inv-sum').textContent};
    });
  };
  const loc = s=>page.locator(s);
  const form = loc('[data-pay-form]'), amt = form.locator('#gcoAmt'), fx = form.locator('#gcoFx');
  const submit = form.locator('[type=submit]'), check = form.locator('[data-confirm-balance]');
  const preview = form.locator('[data-estimate]'), unit = form.locator('#gcoCur');
  const enter = async () => { await loc('[data-pay]').click(); await amt.waitFor(); };
  const cancel = () => form.locator('[data-close]').click();
  const totals = async (state,paid,after) => {
    assert.ok(await preview.isVisible());
    assert.equal(await preview.getAttribute('data-state'),state);
    assert.equal(await preview.locator('[data-received-usd]').textContent(),paid+'$');
    assert.equal(await preview.locator('[data-result-usd]').textContent(),after+'$');
  };
  const fit = async () => assert.deepEqual(await form.evaluate(node =>
    [...node.querySelectorAll('.gco-estimate,.gco-estimate>div,.gco-receipt-grid,.form-field,.gco-current,.gco-check,.gco-rate-pair,.gco-rate-pair>div,.modal-foot,button,select'),node,node.closest('.gl-modal')]
      .filter(el=>el.clientWidth && el.scrollWidth > el.clientWidth+1).map(el=>[el.id||el.className,el.scrollWidth,el.clientWidth])),[]);
  await setSiteLanguage(page,'en');
  const rows = loc('[data-history=goods] tbody tr'), filter = loc('[data-unpriced-only]');
  await show([line,free,...Array.from({length:14},(_,i)=>({...free,item_type:'Goods '+i})),unpriced,missing]);
  assert.equal(await rows.count(),15);
  assert.match(await rows.nth(1).innerText(),/0\.00\$/);
  await filter.click();
  assert.equal(await filter.getAttribute('aria-pressed'),'true');
  assert.equal(await rows.count(),2);
  for (const row of await rows.all()) {
    assert.match(await row.innerText(),/Awaiting pricing/);
    assert.doesNotMatch(await row.innerText(),/0\.00\$|Unpaid/i);
  }
  const search = loc('[data-history=goods] input');
  await search.fill('Volume');
  assert.equal(await rows.count(),1);
  await search.fill('Free');
  assert.equal(await rows.count(),0);
  await filter.click();
  assert.equal(await rows.count(),1);
  const statement=await print();
  assert.equal(statement.count,18);
  assert.deepEqual(statement.receipts[0], ['Date','Load','Payment amount','Method']);
  assert.equal(statement.receipts[1][2],'8.00$','a USD payment appears just once');
  assert.match(statement.summary,/24\.00\$.*36,000 IQD.*8\.00\$.*16\.00\$/);
  const invoice=await print('two');
  assert.match(invoice.summary,/Awaiting pricing/);
  assert.doesNotMatch(invoice.body+invoice.summary,/0\.00\$|16\.00\$|Unpaid/i);
  const ownRate=await print('one');
  assert.match(ownRate.summary,/33,600 IQD/);
  assert.doesNotMatch(ownRate.summary,/16\.00\$/);
  console.log('✓ Price filters compose with history search. Statements and per-load invoices keep their own totals and rates.');

  await enter();
  await amt.fill('١٢٫٨٠');
  await totals('due','12.80','3.20');
  assert.ok(!await check.isVisible());
  await unit.selectOption('IQD');
  assert.equal(await amt.inputValue(),'');
  assert.ok(!await preview.isVisible());
  await amt.fill('۱۵۰۷٫۵۰');
  await totals('due','1.01','14.99');
  await form.locator('[data-all]').click();
  assert.equal(await amt.inputValue(),'24000');
  await totals('paid','16.00','0.00');
  await amt.fill('1');
  await submit.click();
  assert.match(await form.locator('[data-usd-hint]').innerText(),/zero USD/);
  assert.ok(!await preview.isVisible());
  await amt.fill('24001');
  await totals('paid','16.00','0.00');
  await amt.fill('27000');
  await totals('credit','18.00','2.00');
  for (const [lang,width,credit] of [['ckb',390,'باڵانسی زیادە دوای پارەدان'],['ar',360,'الرصيد الدائن بعد الدفع'],['en',320,'Credit after payment'],['en',1280,'Credit after payment']]) {
    await page.setViewportSize({width,height:760});
    await setSiteLanguage(page,lang);
    assert.equal(await preview.locator('[data-result-label]').innerText(),credit);
    await fit();
  }
  await submit.click();
  assert.equal(posts.length,0);
  assert.ok(await check.evaluate(el=>document.activeElement===el));
  await check.check();
  await fx.fill('1400');
  assert.ok(!await check.isChecked());
  await check.check();
  await amt.fill('28000');
  assert.ok(!await check.isChecked());
  await totals('credit','20.00','4.00');
  await check.check();
  await submit.click();
  await form.locator('[data-payment-error=period_locked]').waitFor();
  assert.equal(posts.length,1);
  assert.equal(posts[0].action,'record_payment');
  assert.equal(posts[0].data.amount,'28000');
  assert.equal(posts[0].data.fx_iqd_per_usd,'1400');
  assert.equal(posts[0].data.currency,'IQD');
  assert.equal(posts[0].data.customer_key,customer.key);
  await cancel();
  console.log('✓ Preview, cent rounding, changing credit, confirmation and all three languages passed.');

  await show([missing],{billed_usd:0,paid_usd:0,payments:0,due_usd:0,unpriced_lines:1},null);
  assert.deepEqual(await loc('.gco-account-totals strong').allTextContents(),['—','0.00$','—','1']);
  await enter();
  assert.ok(!await form.locator('[data-all]').isVisible());
  await unit.selectOption('IQD');
  assert.equal(await fx.inputValue(),'');
  await amt.fill('1000');
  await submit.click();
  assert.ok(!await preview.isVisible());
  await fx.fill('1500');
  await totals('credit','0.67','0.67');
  await cancel();
  await show([line],{billed_usd:24,paid_usd:30,payments:1,due_usd:-6});
  await enter();
  assert.match(await form.locator('.gco-current').innerText(),/Credit[\s\S]*6\.00\$/);
  assert.ok(!await form.locator('[data-all]').isVisible());
  await amt.fill('1.05');
  await totals('credit','1.05','7.05');
  await submit.click();
  await cancel();
  await show([line],{billed_usd:24,paid_usd:0,payments:0,due_usd:12});
  await enter();
  await amt.fill('12');
  await totals('due','12.00','12.00');
  assert.ok(!await form.locator('[data-all]').isVisible());
  assert.match(await form.locator('[data-confirm-box]').innerText(),/previously marked as paid/);
  await submit.click();
  await amt.fill('999999999');
  await submit.click();
  assert.ok(!await preview.isVisible());
  assert.equal(posts.length,1);
  await cancel();
  assert.deepEqual(errors,[]);
  console.log('✓ Prepayments, missing FX, legacy flags, credit and excessive amounts cannot silently submit.');

  await show([line],{...balance, paid_usd:1.01,due_usd:22.99},1600,
    {load_id:'one',load_code:'L-01',currency:'IQD',amount:1507.5,fx_iqd_per_usd:1500});
  const paid = loc('[data-history=payments] tbody tr').first();
  const details = /1,507\.5 IQD.*In USD.*1\.01\$.*1\$ = 1,500 IQD/;
  assert.match(await paid.textContent(),details);
  const single = await print('one');
  assert.deepEqual(single.receipts[0], ['Date','Payment amount','Method']);
  assert.match(single.receipts[1][1],details);
  const combined = await print();
  assert.equal(combined.receipts[1][1],'L-01');
  assert.match(combined.receipts[1][2],details);
  console.log('✓ Each receipt keeps its original amount, recorded conversion and load, independent of the current FX rate.');

  // A stored rate is specific to its load. An account can contain several
  // rates, but a receipt uses the amount and rate the clerk actually approved.
  const reference = form.locator('#gcoLoad'), warning = form.locator('[data-fx-mismatch]');
  const approve = warning.locator('[data-confirm-rate]'), useSaved = warning.locator('[data-use-load-rate]');
  const stored = [{...line,fx_iqd_per_usd:1680},{...unpriced,fx_iqd_per_usd:1690}];
  await show(stored,balance,1690);
  await enter();
  await unit.selectOption('IQD');
  await form.locator('[data-all]').click();
  assert.equal(await amt.inputValue(),'27040');
  assert.ok(!await warning.isVisible());
  await reference.selectOption('one');
  assert.equal(await fx.inputValue(),'1690');
  assert.equal(await amt.inputValue(),'27040');
  assert.equal(await warning.locator('[data-load-rate]').textContent(),'1,680 IQD');
  assert.equal(await warning.locator('[data-receipt-rate]').textContent(),'1,690 IQD');
  for (const [lang,width,button] of [['ar',360,'استخدم سعر الشحنة'],['ckb',320,'نرخی بارەکە بەکاربهێنە'],['en',390,'Use load rate']]) {
    await page.setViewportSize({width,height:720});
    await setSiteLanguage(page,lang);
    assert.equal(await useSaved.innerText(),button);
    await fit();
  }
  const before=posts.length;
  await submit.click();
  assert.equal(posts.length,before);
  assert.ok(await approve.evaluate(el=>el===document.activeElement));
  await approve.check();
  await reference.selectOption('two');
  assert.ok(!await warning.isVisible());
  await reference.selectOption('one');
  assert.ok(!await approve.isChecked());
  await useSaved.click();
  assert.equal(await fx.inputValue(),'1680');
  assert.equal(await amt.inputValue(),'26880');
  await totals('paid','16.00','0.00');
  assert.ok(!await warning.isVisible());
  assert.equal(posts.length,before);
  await submit.click();
  await form.locator('[data-payment-error=period_locked]').waitFor();
  assert.equal(posts.length,before+1);
  assert.equal(posts.at(-1).data.load_id,'one');
  assert.equal(posts.at(-1).data.fx_iqd_per_usd,'1680');
  await cancel();
  await enter();
  await reference.selectOption('one');
  assert.ok(!await warning.isVisible());
  await unit.selectOption('IQD');
  await amt.fill('16900');
  await approve.check();
  await fx.fill('1691');
  assert.ok(!await approve.isChecked());
  await approve.check();
  await amt.fill('16910');
  assert.ok(!await approve.isChecked());
  await fx.fill('');
  assert.ok(await approve.isDisabled());
  await useSaved.click();
  assert.equal(await amt.inputValue(),'16910','manual amounts are never recalculated');
  await fx.fill('١٦٩١');
  await totals('due','10.00','6.00');
  await approve.check();
  await submit.click();
  await form.locator('[data-payment-error=period_locked]').waitFor();
  assert.equal(posts.length,before+2);
  assert.equal(posts.at(-1).data.fx_iqd_per_usd,'1691');
  assert.equal(posts.at(-1).data.amount,'16910');
  await cancel();
  assert.deepEqual(errors,[]);
  console.log('✓ Mismatched IQD rates require a choice. Recheck on load, amount and FX changes. All three languages fit.');
} finally { await browser.close(); }
