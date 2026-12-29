// Use the Pages build and isolated Cargo fixtures, including a deliberately
// late reply, two permission levels and dates at the Dubai / Erbil day boundary.
import assert from 'node:assert/strict';
import { cargoLoadsMock, staffProfile } from './harness/mock-supabase.mjs';
import { launchStaffBrowser, openLoad, setSiteLanguage, staffPage } from './harness/staff-page.mjs';

const browser = await launchStaffBrowser();
let restricted = false;
let incomplete = false;
const fixture = (url, request) => {
  const data = cargoLoadsMock(url, request);
  if (incomplete && data.loads) return { ok: true };
  const air = data.loads?.find(l => l.load_code === 'DXB-AIR-1');
  if (air) air.shipped_at = '2026-12-05T20:30:00Z';
  if (restricted && data.can) data.can = { ...data.can, money: false, rates: false, manage: false, deliver: false };
  return data;
};
const overrides = { 'fn:cargo-loads': fixture };
try {
  const { page, errors, seen } = await staffPage(browser, { tab: 'loads-dubai', overrides });
  const tab = name => page.evaluate(name => window.gcStaffLoadTab(name), name);
  const row = name => page.locator('tr[data-load]').filter({ hasText: name });
  const noOverflow = async label => {
    const clipped = await page.evaluate(() => [...document.querySelectorAll('html,#view,.gl-record-wrap,.gl-record-table td')]
      .filter(el => el.clientWidth && el.scrollWidth - el.clientWidth > 1)
      .map(el => [el.className, el.dataset.heading, el.clientWidth, el.scrollWidth]));
    assert.deepEqual(clipped, [], label);
  };
  const at = width => page.setViewportSize({ width, height: 844 });
  const checkFrames = async expected => {
    const sizes = await page.locator('#view .ws-region-photo, #view .ws-branch-graphic').evaluateAll(nodes =>
      nodes.map(el => [el.offsetWidth, el.offsetHeight]));
    assert.equal(sizes.length, expected);
    assert.ok(sizes.every(([w, h]) => w > 0 && Math.abs(w * 5 / 8 - h) <= 1), 'Unexpected photo frames ' + JSON.stringify(sizes));
  };
  const route = mode => page.locator('[data-route-mode="' + mode + '"]').click();
  const land = row('53');
  await land.waitFor();
  const more = page.locator('.ws-more-tools');
  const reports = page.locator('#ws-cargo-extra');
  const checkToolOrder = async () => {
    await reports.locator('[data-tool=scan-test]').waitFor({state:'attached'});
    const order=await reports.locator(':scope > button').evaluateAll(nodes=>nodes.map(b=>b.dataset.tool || b.dataset.op || b.dataset.biz));
    assert.deepEqual(order.slice(-2), ['inventory','scan-test'], 'Inventory and reader test stay together after the cargo actions');
    assert.equal(new Set(order).size,order.length,'Do not duplicate controls on reload');
  };
  await checkToolOrder();
  // A language may load its messages first (scripts/locale-split.mjs).
  const lang = async code => {
    await page.locator('[data-site-lang]:visible').selectOption(code);
    await page.waitForFunction(value => window.GCLocale.lang === value, code);
  };
  await page.locator('.ws-region-photo.ws-city-dubai').waitFor();
  assert.equal(await page.locator('.gl-region-route-icon .ws-icon').count(),3);
  assert.equal(await page.locator('.ws-photo-source,a[href*="/staff-photos/credits"]').count(),0);
  assert.equal(await page.locator('.gl-region-mode[aria-pressed=true] em').innerText(),'1');
  assert.equal(await row('54').locator('time').count(), 0);
  assert.equal(await land.locator('.gl-dispatched').innerText(), '05/12/2026 · 09:00');
  assert.equal(await land.locator('[data-heading="کڕیار"]').innerText(), '5');
  assert.equal(await land.locator('[data-heading="کارتۆن"]').innerText(), '18');
  assert.deepEqual(await page.evaluate(() => [null, 'bad', '2026-12-05'].map(window.gcCargoKit.dispatchTime)), ['—', '—', '05/12/2026']);
  for (const width of [320, 375, 390, 430, 768, 900, 901, 1024, 1365, 1366, 1440]) {
    await at(width);
    assert.equal(await land.locator('.gl-expand').isVisible(), width <= 1365);
    assert.equal(await land.locator('[data-heading="کرایەوە"]').isVisible(), width > 1365);
    assert.ok(await land.locator('.gl-dispatched').isVisible());
    assert.equal(await more.isVisible(),width<=900);
    assert.equal(await reports.locator('[data-op=accounts]').isVisible(),width>900);
    for (const key of ['[data-tool=inventory]','[data-tool=scan-test]']) {
      assert.equal(await reports.locator(key).isVisible(),width>900,key+' in tools at '+width);
    }
    for (const key of ['[data-op=pending]','[data-biz=warehouse]','.gl-ops [data-tool=work-queue]','[data-new-load]']) {
      assert.ok(await page.locator('#view '+key).isVisible(),key+' at '+width);
    }
    if (width<=900) {
      assert.ok(await page.evaluate(()=>{
        const work=document.querySelector('.gl-ops [data-tool=work-queue]');
        return Math.abs(work.getBoundingClientRect().top-document.querySelector('.ws-more-tools').getBoundingClientRect().top)<2;
      }),'Work and reports share the last row at '+width);
      const rows=await page.locator('.gl-region-mode').evaluateAll(nodes=>nodes.map(n=>n.offsetTop));
      assert.equal(new Set(rows).size,1,'One row for all modes');
    }
    await checkFrames(1);
    await noOverflow('Dubai at ' + width);
  }
  await at(320);
  const countReads=()=>seen.filter(line=>line.startsWith('GET ') && line.includes('cargo-loads')).length;
  const initialReads=countReads();
  // WebKit can finish resizing before the mobile button is visible. A key
  // press on the still-hidden control would send Enter to the document.
  await more.waitFor({state:'visible'});
  await more.press('Enter');
  assert.equal(await more.getAttribute('aria-expanded'),'true');
  assert.equal(await more.getAttribute('aria-controls'),'ws-cargo-extra');
  for (const [code,title] of [['en','Reports & tools'],['ar','التقارير والأدوات'],['ckb','ڕاپۆرت و ئامرازەکان']]) {
    await lang(code);
    assert.equal((await more.innerText()).trim(),title);
    assert.ok(await reports.locator('[data-op=accounts]').isVisible());
    assert.equal(await reports.locator('button:visible').count(),7);
    assert.ok(await reports.locator('[data-tool=inventory]').isVisible());
    assert.ok(await reports.locator('[data-tool=scan-test]').isVisible());
    await noOverflow('Expanded reports '+code);
  }
  await more.press('Space');
  assert.equal(await more.getAttribute('aria-expanded'),'false');
  assert.ok(await reports.isHidden());
  assert.equal(countReads(),initialReads,'Changing the label and opening tools does not re-fetch loads');
  await land.locator('.gl-expand').press('Enter');
  assert.equal(await land.locator('.gl-expand').getAttribute('aria-expanded'), 'true');
  assert.ok(await land.locator('[data-heading="کرایەوە"]').isVisible());
  await noOverflow('Expanded land load');
  await land.locator('.gl-view-load').press('Enter');
  await page.locator('.gl-lines').waitFor();
  assert.equal(await page.locator('h1 .mono').first().innerText(), '53');
  assert.equal(await page.locator('.section-head time').innerText(), '05/12/2026 · 09:00');
  await page.locator('.gl-types summary').click();
  await page.locator('.gl-types table').waitFor();
  await noOverflow('Expanded cargo summary');
  await at(1366);
  await noOverflow('Load detail at desktop width');
  await at(320);
  await page.locator('.gl-types summary').click();
  await page.locator('[data-show-items]').click();
  assert.ok(await page.locator('.gl-toolbar').evaluate(el => el === document.activeElement && el.getBoundingClientRect().top < 160));
  await page.locator('[data-q]').fill('GC-1012');
  assert.equal(await page.locator('tr[data-item]').count(), 2);
  assert.match(await page.locator('.gl-lines tbody').innerText(), /IHERB/);
  await page.locator('[data-q]').fill('');
  const review=page.locator('.gl-review');
  await review.locator('summary').click();
  await noOverflow('Check rows on a small phone');
  await page.locator('[data-q]').fill('no matching rows');
  await review.locator('[data-gap=gap-phone]').click();
  assert.equal(await page.locator('[data-q]').inputValue(), '');
  assert.equal(await page.locator('tr[data-item]').count(),1);
  assert.match(await page.locator('.gl-lines tbody').innerText(),/GC-1031/);
  await review.locator('[data-gap=gap-incomplete]').click();
  assert.equal(await page.locator('tr[data-item]').count(),1);
  assert.equal(await page.locator('[data-pick]').count(),0);
  await page.locator('[data-filter=ready]').click();
  assert.equal(await page.locator('tr[data-item]').count(),1);
  assert.match(await page.locator('.gl-lines tbody').innerText(),/GC-1031/);
  assert.equal(await page.locator('[data-filter=ready]').getAttribute('aria-pressed'), 'true');
  const target=page.locator('.gl-pick-area').first();
  assert.ok(await target.evaluate(el=>el.clientHeight>=44 && el.clientWidth>=44));
  await target.click({position:{x:4,y:4}});
  assert.ok(await page.locator('[data-pick]').first().isChecked());
  assert.equal(await page.locator('#glModal').count(),0);
  assert.ok(await page.locator('[data-bulk]').isVisible());
  await page.locator('[data-pick]').first().uncheck();
  assert.ok(await page.locator('[data-bulk]').isHidden());
  await page.locator('.gl-lines .gl-expand').first().click();
  await noOverflow('Expanded item on a small phone');
  await page.locator('[data-filter=all]').click();
  await page.locator('[data-open]').first().click();
  await page.locator('#glModal .gl-gallery').first().waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#glModal').waitFor({ state: 'detached' });
  await page.locator('.gl-back').click();
  await route('air');
  await row('DXB-AIR-1').waitFor();
  assert.equal(await row('DXB-AIR-1').locator('time').innerText(), '05/12/2026 · 23:30');
  assert.equal(await row('DXB-AIR-1').locator('[data-heading="کڕیار"]').innerText(), '8');
  await noOverflow('Dubai air');
  await route('sea');
  await page.locator('#view .gl .empty').waitFor();
  await tab('loads-china');
  await route('sea');
  await row('CN-SEA-1').locator('.gl-view-load').click();
  await page.locator('.gl-lines').waitFor();
  assert.match(await page.locator('.gl-lines').innerText(), /FURNITURE/);
  assert.match(await page.locator('.gl-lines').innerText(), /CBM/);
  await noOverflow('China sea');
  const erbilBadge = 'GET /functions/v1/business-controls?erbil_attention=1';
  assert.ok(!seen.includes(erbilBadge), 'No Erbil badge request while browsing origin branches');
  await tab('loads-erbil');
  await row('DXB-AIR-1').waitFor();
  await page.locator('[data-tool="erbil-requests"][data-erbil-review="0"]').first().waitFor({state:'attached'});
  assert.equal(seen.filter(call=>call===erbilBadge).length,1,'Fetch only the count once when opening Erbil');
  for (const key of ['erbilScan','delivery','pending']) assert.ok(await page.locator('#view [data-op="'+key+'"]').isVisible());
  await page.locator('.ws-arrival-title .ws-region-photo.ws-city-erbil').waitFor();
  assert.equal(await page.locator('.ws-photo-source,a[href*="/staff-photos/credits"]').count(),0);
  await checkFrames(1);
  assert.equal(await reports.locator('[data-tool=inventory],[data-tool=scan-test]').count(),2);
  await checkToolOrder();
  assert.ok(await page.locator('.gl-ops [data-tool=erbil-requests]').isVisible());
  await noOverflow('Erbil inbound');
  await tab('manifest');
  await page.locator('[data-mm=land]').click();
  await page.locator('[data-manifest-open]').first().click();
  await page.locator('.gcs-manifest-table').waitFor();
  assert.equal(await page.locator('.section-head time').innerText(), '05/12/2026 · 09:00');
  await noOverflow('Manifest goods');
  await tab('wh-erbil');
  await page.locator('.gcs-origin-places .ws-city-dubai').waitFor();
  for (const width of [320, 680, 681, 1024, 320]) {
    await at(width);
    await checkFrames(3);
    const rows = await page.locator('[data-warehouse-origin]').evaluateAll(nodes => nodes.map(el => el.offsetTop));
    assert.equal(new Set(rows).size, width <= 680 ? 3 : 1);
    await noOverflow('Erbil origins at ' + width);
  }
  await page.locator('[data-warehouse-origin=dubai]').click();
  await page.locator('.gcs-onway [data-open-load]').waitFor();
  assert.match(await page.locator('.gcs-onway').innerText(), /DXB-AIR-1/);
  await noOverflow('Erbil warehouse');
  await page.locator('[data-warehouse-origin=china]').click();
  await page.locator('[data-warehouse-origin=china][aria-selected=true]').waitFor();
  assert.equal(await page.locator('.gcs-onway').count(), 0);

  restricted = true;
  await tab('loads-dubai');
  await route('land');
  await land.waitFor();
  await land.locator('.gl-expand').click();
  assert.doesNotMatch(await page.locator('table').innerText(), /\$|IQD/);
  assert.equal(await page.locator('[data-rates],[data-op=accounts]').count(), 0);
  await land.locator('.gl-view-load').click();
  await page.locator('.gl-lines').waitFor();
  assert.doesNotMatch(await page.locator('#view').innerText(), /\$|IQD/);
  assert.equal(await page.locator('[data-pick],[data-settings],[data-filter=unpaid]').count(), 0);
  await noOverflow('Restricted cargo detail');
  incomplete = true;
  await page.locator('.gl-back').click();
  await page.locator('[data-retry]').waitFor();
  incomplete = false;
  await page.locator('[data-retry]').click();
  await land.waitFor();

  // Hold a request until the user has switched to a different section.
  const path = '**/functions/v1/cargo-loads?view=loads';
  let release;
  const held = new Promise(resolve => { release = resolve; });
  const delay = async route => {
    if (route.request().method() === 'GET') await held;
    return route.fallback();
  };
  await page.route(path, delay);
  const pending = page.waitForRequest(request => request.method() === 'GET' && request.url().includes('cargo-loads?view=loads'));
  const loading = tab('loads-china');
  await pending;
  await page.locator('#gcStaffMobileDock [data-mobile-tab=warehouses]').click();
  await page.locator('[data-warehouse-place=erbil]').waitFor();
  release();
  await loading;
  await page.unroute(path, delay);
  assert.equal(await page.locator('[data-warehouse-place]').count(), 4);
  assert.deepEqual(seen.filter(call => /^(POST|PATCH|PUT|DELETE) /.test(call)), []);
  assert.deepEqual(errors, []);

  const dubai = await staffPage(browser, { tab: 'loads-dubai', timezoneId: 'Asia/Dubai', overrides });
  await dubai.page.locator('[data-route-mode=air]').click();
  await dubai.page.locator('tr[data-load]').filter({ hasText: 'DXB-AIR-1' }).waitFor();
  assert.equal(await dubai.page.locator('.gl-dispatched').innerText(), '06/12/2026 · 00:30');
  assert.deepEqual(dubai.errors, []);
  // A drawer can be closed after staff open the payment or correction form.
  // Keep a single, readable rejection beside the action in the open form.
  restricted = false;
  const cash = await staffPage(browser, { tab: 'loads-dubai', width: 375, overrides });
  const p = cash.page, attempts = [], requestIds = [];
  await p.route('**/functions/v1/cargo-loads*', async route => {
    const req = route.request();
    if (req.method() !== 'POST') return route.fallback();
    attempts.push(req.postDataJSON().action);
    if (req.postDataJSON().action === 'record_payment') requestIds.push(req.postDataJSON().data.request_id);
    return route.fulfill({ status: 409, json: { error: 'Closed', code: 'period_locked' },
      headers: { 'access-control-allow-origin': '*' } });
  });
  await p.waitForFunction(() => window.gcCargoKit?.state.can?.rates && window.gcCargoOps?.account);
  await p.evaluate(() => window.gcCargoOps.account('GC-1001', {
    customer: { key: 'GC-1001', gc_code: 'GC-1001', name: 'Test' },
    balance: { billed_usd: 24, paid_usd: 8, payments: 1, due_usd: 16 }, fx_iqd_per_usd: 1500,
    lines: [{load_id:'open-1',load_code:'L-1',amount_usd:24,boxes:1,weight_kg:2,rate_usd_per_kg:12,item_type:'Test'}],
    payments: [{ id: 'cash01', amount: 8, currency: 'USD', received_on: '2026-12-10', method: 'cash', in_cash_book: true }]
  }));
  for (const [open, field, value] of [['[data-pay]', '#gcoAmt', '12.80'], ['[data-void]', '#gcoReason', 'Correction']]) {
    await p.locator(open).click();
    const form = p.locator('#glModal form'), warning = form.locator('[role=alert][data-payment-error=period_locked]');
    if (field === '#gcoAmt') {
      const unit = form.locator('#gcoCur'), amount = form.locator(field), fx = form.locator('#gcoFx');
      await unit.selectOption('IQD');
      await form.locator('[data-all]').click();
      assert.equal(await amount.inputValue(), '24000');
      await unit.selectOption('USD');
      assert.equal(await amount.inputValue(), '16');
      await unit.selectOption('IQD');
      await fx.fill('١٤٠٠');
      assert.equal(await amount.inputValue(), '22400');
      assert.equal(await form.locator('[data-due-iqd]').innerText(), '22,400 IQD');
      await fx.fill('');
      assert.equal(await amount.inputValue(), '');
      await fx.fill('1500');
      assert.equal(await amount.inputValue(), '24000');
      await amount.fill('12000');
      await fx.fill('1450');
      assert.equal(await amount.inputValue(), '12000');
      await unit.selectOption('USD');
      assert.equal(await amount.inputValue(), '');
      await amount.fill('4.75');
      await unit.selectOption('IQD');
      assert.equal(await amount.inputValue(), '');
      await amount.fill('24,000');
      await form.locator('button[type=submit]').click();
      assert.equal(attempts.length, 0);
      assert.match(await form.locator('[data-usd-hint]').innerText(), /24000/);
      await unit.selectOption('USD');
      assert.equal(await amount.inputValue(), '');
    }
    await form.locator(field).fill(value);
    for (const [lang, message, unit, full] of [
      ['ckb', 'سندوق بۆ ئەم ماوەیە داخراوە', 'جۆری دراو', 'کۆی ماوە'],
      ['ar', 'الصندوق مغلق لهذه الفترة', 'العملة', 'كامل الرصيد'],
      ['en', 'The cash book is closed', 'Currency', 'Full balance']
    ]) {
      await setSiteLanguage(p, lang);
      if (field === '#gcoAmt') {
        assert.equal(await form.locator('label[for=gcoCur]').innerText(), unit);
        assert.equal(await form.locator('[data-all]').innerText(), full);
      }
      // Switch to English while the previous notice is still shown.
      if (lang !== 'en') await form.locator('button[type=submit]').click();
      await warning.filter({ hasText: message }).waitFor();
      assert.equal(await warning.count(), 1);
      await p.waitForFunction(() => {
        const form = document.querySelector('#glModal form');
        const frame = form.closest('.gl-modal').getBoundingClientRect();
        const action = form.querySelector('button[type=submit]').getBoundingClientRect();
        const notice = form.querySelector('[data-payment-error=period_locked]').getBoundingClientRect();
        return action.bottom <= frame.bottom + 1 && notice.top >= frame.top - 1;
      }, null, { timeout: 5000 });
      assert.equal(await form.locator(field).inputValue(), value);
      assert.ok(await form.locator('button[type=submit]').isEnabled());
      assert.ok(await warning.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    }
    await form.locator('[data-close]').click();
  }
  assert.deepEqual(attempts, ['record_payment', 'record_payment', 'void_payment', 'void_payment']);
  assert.match(requestIds[0], /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.equal(requestIds[1], requestIds[0]);
  assert.deepEqual(cash.errors, []);
  console.log('Closed cash period explains both refused actions in three languages and keeps staff input.');
  // An empty warehouse, a first receipt saved while the network drops,
  // and the difference between a missing report and zero balances.
  const initial = await staffPage(browser, { tab:'loads-dubai', width:360, overrides: {
    'fn:cargo-loads': (url, req) => ({...fixture(url, req), loads:[]})
  } });
  const first = initial.page, sent = [];
  const reply = (route, status, json) => route.fulfill({status, json, headers:{'access-control-allow-origin':'*'}});
  await first.locator('[data-new-load]').waitFor();
  await setSiteLanguage(first, 'en');
  await first.route('**/functions/v1/cargo-loads*', route => {
    if (route.request().method() !== 'POST') return route.fallback();
    sent.push(route.request().postDataJSON().data);
    return sent.length === 1 ? reply(route, 200, {}) : reply(route, 409, {code:'load_exists'});
  });
  await first.locator('[data-new-load]').click();
  assert.equal(await first.inputValue('#glNewCode'), '1');
  const coverageNote = first.locator('#glModal [data-route-coverage]');
  await coverageNote.waitFor({state:'hidden'});
  await first.selectOption('#glNewRoute','dubai/air');
  assert.match(await coverageNote.innerText(),/Only an estimate/);
  await first.selectOption('#glNewRoute','dubai/sea');
  assert.match(await coverageNote.innerText(),/no cargo rate/);
  await first.selectOption('#glNewRoute','dubai/land');
  await coverageNote.waitFor({state:'hidden'});
  const suggestions=await first.evaluate(()=>{
    const kit=window.gcCargoKit;
    const prior=kit.state.loads;
    try {
      kit.state.loads=[{origin:'dubai',mode:'land',load_code:'28-12-2026'}];
      const first=kit.suggestCode('dubai','land');
      kit.state.loads.push({origin:'dubai',mode:'land',load_code:'48-52'});
      return [first,kit.suggestCode('dubai','land')];
    } finally {kit.state.loads=prior;}
  });
  assert.deepEqual(suggestions,['1','53']);
  assert.equal(await first.inputValue('#glNewFx'), '1680');
  await first.fill('#glNewFx', '۱٬۵۰۰');
  await first.click('#glModal [data-save]');
  await first.locator('[data-create-error]:visible').waitFor();
  assert.equal(sent.length, 0);
  await first.fill('#glNewCode', '١');
  await first.fill('#glNewFx', '۱۵۰۰٫۵');
  await first.locator('#glModal [data-save]').evaluate(b => { b.click(); b.click(); });
  await first.locator('[data-review-list]:visible').waitFor();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].load_code, '1');
  assert.equal(sent[0].fx_iqd_per_usd, 1500.5);
  assert.match(sent[0].client_load_id, /^[a-f0-9-]{36}$/i);
  assert.ok(await first.isDisabled('#glNewCode'));
  await first.click('#glModal [data-save]');
  await first.locator('[data-create-error]').filter({hasText:'already exists'}).waitFor();
  assert.deepEqual(sent, [sent[0],sent[0]]);
  await first.click('[data-review-list]');
  await first.locator('[data-new-load]').waitFor();

  const debts = [{ok:true}, {ok:true,debtors:[],total_due_usd:55}, {ok:true,debtors:[],total_due_usd:0}];
  await first.route('**/functions/v1/cargo-loads?view=debts', route => reply(route, 200, debts.shift()));
  await first.evaluate(() => window.gcCargoOps.accounts());
  for (let tries = 0; tries < 2; tries++) {
    await first.locator('#view [role=alert]').filter({hasText:'Report data is incomplete'}).waitFor();
    assert.doesNotMatch(await first.locator('#view').innerText(), /No customers with balances/);
    await first.click('[data-retry]');
  }
  await first.locator('[data-acc-code]').waitFor();
  assert.match(await first.locator('#view').innerText(), /No customers with balances/);
  await first.route('**/functions/v1/cargo-loads?view=account&code=GC-340', route =>
    reply(route, 404, {error:'This customer has no cargo yet', code:'no_cargo'}));
  await first.fill('[data-acc-code]', '٣٤٠');
  await first.click('[data-open-acc] button');
  await first.locator('[data-account-status]').filter({hasText:'No loads have been recorded'}).waitFor();
  assert.equal(await first.locator('[data-pay]').count(), 0);
  assert.deepEqual(initial.errors, []);

  // The view can be small even when the ledger isn't. Find a customer well
  // beyond the first page, then search a different page of each history.
  const debtors = Array.from({length:1042}, (_, i) => ({
    key:'ledger-' + (i+1), gc_code:'GC-' + (i+1001), name:'Fixture ' + (i+1),
    lines:31, billed_usd:93, paid_usd:36, due_usd:57
  }));
  debts.push({ok:true, debtors, total_due_usd:57*debtors.length});
  const ledger = {
    ok:true, customer:debtors.at(-1), fx_iqd_per_usd:1500, balance:{...debtors.at(-1), payments:30},
    lines:Array.from({length:31}, (_, i) => ({
      load_id:'id-' + (i%2), load_code:'L-' + (i%2), amount_usd:3, boxes:1,
      item_type:'Goods ' + (i+1), weight_kg:2, rate_usd_per_kg:1.5
    })),
    payments:Array.from({length:31}, (_, i) => ({
      id:'p-' + (i+1), received_on:'2026-12-11', currency:'USD', method:'transfer', note:'Entry ' + (i+1),
      load_id:i < 10 ? 'id-0' : null, amount:i === 30 ? 7 : 1, amount_usd:i === 30 ? 7 : 1,
      ...(i === 15 ? {voided_at:'2026-12-12',void_reason:'Corrected'} : {})
    }))
  };
  let accountGets = 0;
  await first.route('**/functions/v1/cargo-loads?view=account&key=ledger-1042', route => {
    accountGets++;
    return reply(route, 200, ledger);
  });
  await first.setViewportSize({width:320, height:844});
  await first.evaluate(() => window.gcCargoOps.accounts());
  const list = first.locator('[data-history=debts]');
  const checkAccountCards = async host => {
    const widths = await host.evaluate(node=>[...node.querySelectorAll('.table-wrap,table,tbody,tr[data-acc],td')].filter(el=>el.clientWidth>0 && el.scrollWidth>el.clientWidth+1)
      .map(el=>[el.className,el.clientWidth,el.scrollWidth]));
    assert.deepEqual(widths,[],'No hidden columns or clipped GC codes in a mobile account');
    assert.ok(await host.locator('tbody tr:first-child [data-heading]').count()>=5);
  };
  await checkAccountCards(list);
  await list.locator('[data-history-next]').click();
  await checkAccountCards(list);
  assert.equal(await list.locator('tr[data-acc]').first().getAttribute('data-acc'), 'ledger-16');
  await first.fill('[data-q]', '٢٠٤٢');
  assert.equal(await list.locator('tr[data-acc]').count(), 1);
  await checkAccountCards(list);
  await list.locator('tr[data-acc="ledger-1042"]').press('Enter');
  const goods = first.locator('[data-history=goods]'), receipts = first.locator('[data-history=payments]');
  const gi = goods.locator('input'), pi = receipts.locator('input');
  await gi.waitFor();
  await checkAccountCards(goods);
  await checkAccountCards(receipts);
  assert.equal(await goods.locator('tbody tr').count(), 15);
  await goods.locator('[data-history-page]').selectOption('2');
  assert.equal(await goods.locator('tbody tr').count(), 1);
  assert.ok(await goods.locator('[data-history-next]').isDisabled());
  assert.match(await goods.locator('tbody').innerText(), /Goods 31/);
  await gi.fill('missing');
  await goods.locator('[data-history-range]').filter({hasText:'No matching records.'}).waitFor();
  await gi.fill('GOODS ۱۷');
  assert.match(await goods.locator('tbody').innerText(), /Goods 17/);
  await first.click('[data-jump-payments]');
  await first.locator('[data-payments-title]:focus').waitFor();
  await pi.fill('corrected');
  assert.equal(await receipts.locator('tr.gco-void').count(), 1);
  assert.equal(await receipts.locator('[data-void]').count(), 0);
  for (const [lang, name] of [['ar','عرض الدفعات'], ['ckb','بینینی پارەدانەکان'], ['en','View payments']]) {
    await setSiteLanguage(first, lang);
    assert.equal(await first.locator('[data-jump-payments]').innerText(), name);
    assert.equal(await gi.inputValue(), 'GOODS ۱۷');
    assert.equal(await pi.inputValue(), 'corrected');
    assert.ok(await first.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  }
  await pi.fill('');
  await receipts.locator('[data-history-page]').selectOption('2');
  await receipts.locator('[data-void="p-31"]').click();
  assert.match(await first.locator('[data-void-form] p').first().innerText(), /7\.00\$/);
  await first.click('[data-void-form] [data-close]');
  assert.equal(await first.locator('.gco-account-totals strong').last().textContent(), '57.00$');
  assert.equal(await first.locator('[data-inv-load] option').count(), 3);
  // The print path must use all matching load lines and non-void receipts
  // regardless of both filters. Keep the print dialog out of the fixture.
  await first.evaluate(() => {
    window.print = () => {
      window.__statementPrinted = true;
      window.dispatchEvent(new Event('afterprint'));
    };
  });
  for (const [loadId, lines, payments] of [['',31,30], ['id-0',16,10]]) {
    await first.selectOption('[data-inv-load]', loadId);
    const sizes = await first.evaluate(() => {
      window.__statementPrinted = false;
      document.querySelector('[data-print]').click();
      const count = css => document.querySelectorAll('#gcoPrintSheet ' + css + ' tbody tr').length;
      return [count('.gco-inv > table'),count('.gco-inv-pay table')];
    });
    assert.deepEqual(sizes, [lines, payments]);
    // A phone may report the end of printing while its preview is still open: the sheet leaves at the next touch.
    // Printing begins after the logo and two frames. Time the phone's touch
    // delay from this specific print call, even on a busy browser runner.
    await first.waitForFunction(() => window.__statementPrinted === true);
    await first.waitForTimeout(700);
    assert.equal(await first.locator('#gcoPrintSheet').count(), 1);
    await first.locator('#pageTitle').click();
    await first.locator('#gcoPrintSheet').waitFor({state:'detached'});
  }
  assert.equal(accountGets, 1);
  assert.equal(sent.length, 2);
  assert.deepEqual(initial.errors, []);
  console.log('Debts, independent history pages, correction, invoice and statement use one account snapshot.');
  await initial.context.close();

  // The page of one load: one coloured button, the work of the moment. A phone folds the tools that are not
  // needed every day under one button; a computer hides nothing.
  const L54 = '7a1f0000-0000-4000-8000-000000000054';
  const KEYS = {
    camera: '[data-bulk-scan]', receive: '[data-receive]', loading: '[data-loading-open]', goods: '[data-show-items]',
    weigh: '[data-weigh-open]', scan: '[data-op=erbilScan]', deliver: '[data-op=delivery]', add: '[data-er-goods-open]',
    arrive: '[data-status=arrived]', close: '[data-status=closed]', back: '[data-status=receiving]', price: '[data-apply]',
    costs: '[data-biz=expenses]', time: '[data-biz=transit]', freight: '[data-settings]', excel: '[data-export]',
    requests: '[data-tool=erbil-requests]', work: '[data-tool=work-queue]',
  };
  let stage, unpriced = 0, can = {};
  const one = await staffPage(browser, { tab: 'loads-dubai', overrides: { 'fn:cargo-loads': (url, request) => {
    const data = cargoLoadsMock(url, request);
    if (url.searchParams.get('view') !== 'load') return data;
    data.load = { ...data.load, id: L54, load_code: '54', status: stage };
    data.summary.total = { ...data.summary.total, unpriced };
    return { ...data, can: { ...data.can, register: true, ...can } };
  } } });
  const bar = one.page.locator('[data-work-load]'), fold = bar.locator('.ws-more-tools');
  const shown = () => one.page.evaluate(keys => Object.keys(keys).filter(k =>
    document.querySelector('[data-work-load] ' + keys[k])?.checkVisibility()).sort(), KEYS);
  const width = async px => { await one.page.setViewportSize({ width: px, height: 844 }); await fold.waitFor({ state: px <= 900 ? 'visible' : 'hidden' }); };
  const fits = async label => assert.deepEqual(await one.page.evaluate(() => [...document.querySelectorAll('html,#view,[data-work-load] button,.gl-load-kpi .kpi,.gl-load-kpi .kpi *')]
    .filter(el => el.clientWidth && el.scrollWidth - el.clientWidth > 1).map(el => [el.className, el.textContent.trim().slice(0, 40), el.clientWidth, el.scrollWidth])), [], label);
  for (const [status, main, near, far, rights = {}, count = 0] of [
    ['receiving', 'camera', ['receive', 'loading', 'goods'], ['costs', 'time', 'freight', 'excel', 'requests', 'work']],
    ['shipped', 'weigh', ['scan', 'arrive', 'goods'], ['loading', 'back', 'costs', 'time', 'freight', 'excel', 'requests', 'work']],
    ['arrived', 'weigh', ['scan', 'deliver', 'add', 'close', 'price', 'goods'], ['loading', 'costs', 'freight', 'excel', 'requests', 'work'], {}, 2],
    ['closed', null, ['goods'], ['loading', 'arrive', 'costs', 'excel', 'requests', 'work']],
    ['receiving', 'camera', ['receive', 'loading', 'goods'], ['time', 'excel', 'requests', 'work'], { money: false, rates: false, manage: false }],
  ]) {
    stage = status; can = rights; unpriced = count;
    await one.page.setViewportSize({ width: 390, height: 844 });
    await one.page.evaluate(() => document.querySelector('[data-work-load]')?.remove());
    await openLoad(one.page, L54);
    const first = [main, ...near].filter(Boolean).sort(), all = [...first, ...far].sort();
    assert.deepEqual(await bar.locator('.btn.primary').evaluateAll((nodes, own) => nodes.map(n => n.matches(own)), KEYS[main] || 'x'), main ? [true] : [], 'One coloured button: ' + status);
    for (const px of [900, 390, 320]) {
      await width(px);
      assert.deepEqual(await shown(), first, status + ' at ' + px);
      // offsetTop: the button below the mouse is lifted by a pixel.
      const { full, boxes } = await bar.evaluate(el => ({ full: el.offsetWidth,
        boxes: [...el.children].filter(b => b.checkVisibility()).map(b => [b.offsetTop, b.offsetWidth, b.offsetHeight]) }));
      if (main) assert.deepEqual([await bar.locator('button').first().evaluate((b, own) => b.matches(own), KEYS[main]), boxes[0][1]], [true, full], 'The work of the moment comes first, as wide as the page');
      for (const top of new Set(boxes.map(b => b[0]))) {
        const row = boxes.filter(b => b[0] === top).map(b => b[1]);
        assert.ok(row.length <= 2 && Math.abs(row.reduce((a, b) => a + b, 7 * (row.length - 1)) - full) <= 2 && Math.max(...row) - Math.min(...row) <= 1, 'Even rows ' + JSON.stringify([status, px, row, full]));
      }
      assert.ok(boxes.every(b => b[2] >= 44), 'Large enough for a finger');
      await fits(status + ' folded at ' + px);
    }
    assert.equal(await fold.getAttribute('aria-expanded'), 'false');
    assert.equal(await fold.getAttribute('aria-controls'), await bar.locator('.ws-extra').getAttribute('id'));
    await fold.click();
    assert.equal(await fold.getAttribute('aria-expanded'), 'true');
    assert.deepEqual(await shown(), all, status + ' unfolded');
    await fits(status + ' unfolded');
    await fold.click();
    assert.deepEqual(await shown(), first, status + ' folded again');
    for (const px of [901, 1280]) { await width(px); assert.deepEqual(await shown(), all, status + ' on a computer'); await fits(status + ' at ' + px); }
  }
  // The script with the continuous camera did not load: the receive form is the coloured button.
  stage = 'receiving'; can = {};
  await one.page.evaluate(() => { window.gcCargoOps = { ...window.gcCargoOps, bulkReceive: undefined }; document.querySelector('[data-work-load]')?.remove(); });
  await openLoad(one.page, L54);
  assert.deepEqual(await bar.locator('.btn.primary').evaluateAll(nodes => nodes.map(n => n.matches('[data-receive]'))), [true]);
  // The four small numbers stand in one row on a phone and the money below them keeps its place.
  stage = 'arrived';
  await one.page.setViewportSize({ width: 390, height: 844 });
  await openLoad(one.page, L54);
  for (const [code, label] of [['ckb', 'زیاتر'], ['ar', 'المزيد'], ['en', 'More']]) {
    await setSiteLanguage(one.page, code);
    await one.page.waitForFunction(text => document.querySelector('[data-work-load] .ws-more-tools').textContent.trim() === text, label);
    assert.equal(await fold.locator('.ws-icon').count(), 1);
    for (const px of [390, 320]) {
      await width(px);
      const tops = await one.page.locator('.gl-load-kpi .kpi').evaluateAll(nodes => nodes.map(n => n.offsetTop));
      assert.equal(tops.length, 8);
      assert.equal(new Set(tops.slice(0, 4)).size, 1, 'Customers, lines, cartons and pieces in one row');
      assert.deepEqual([tops[4] > tops[0], tops[4] === tops[5], tops[6] > tops[4], tops[6] === tops[7]], [true, true, true, true], 'Two larger numbers in a row below');
      await fits('Numbers in ' + code + ' at ' + px);
    }
  }
  // This modal stays open when a colleague switches languages. Editing a
  // note must not send prices or a translated default carrier back to the API.
  const prices = one.page.locator('#glModal [data-ls]');
  const updates = [];
  let verify = true;
  await one.page.route('**/functions/v1/cargo-loads**', async route => {
    const req = route.request();
    if (req.method() !== 'POST' || req.postDataJSON().action !== 'update_load') return route.fallback();
    const patch = req.postDataJSON().data;
    updates.push(patch);
    await route.fulfill({ json: {ok:true,load:{ id:verify ? patch.id : 'another-load',fx_iqd_per_usd:Number(patch.fx_iqd_per_usd ?? 1680) }}, headers:{'access-control-allow-origin':'*'} });
  });
  const openSettings = async () => {
    await bar.locator('.ws-more-tools').waitFor();
    if (await fold.getAttribute('aria-expanded') !== 'true') await fold.click();
    await bar.locator('[data-settings]').click();
    await prices.waitFor();
  };
  const save = async () => {
    await prices.locator('button[type=submit]').click();
    await prices.waitFor({state:'detached'});
    await bar.waitFor();
  };
  // Render in English first, then change languages twice without a reload.
  await one.page.evaluate(() => document.querySelector('[data-work-load]')?.remove());
  await openLoad(one.page, L54);
  await openSettings();
  const fx = prices.locator('#glFx'), name = prices.locator('#glCarrier');
  const notes = prices.locator('#glNotes'), cost = prices.locator('#glFinalCost');
  const amounts = await one.page.locator('.gl-load-kpi strong').allTextContents();
  await notes.fill('Check the cartons');
  for (const [language, hint, gross, label] of [
    ['ar','الوزن أو الحجم أو السعر أو التكلفة غير مكتمل.','الربح قبل المصاريف الأخرى','تكلفة الناقل النهائية بالدولار'],
    ['ckb','هێشتا کێش، قەبارە، نرخ یان تێچوو تەواو نییە.','قازانج پێش خەرجیی تر','تێچووی کۆتایی گواستنەوە بە دۆلار'],
    ['en','Weight, volume, price or cost is incomplete.','Profit before other expenses','Final carrier cost in USD'],
  ]) {
    await setSiteLanguage(one.page,language);
    const last = one.page.locator('.gl-load-kpi .kpi').last();
    assert.equal(await last.locator('small').innerText(),hint);
    assert.equal(await last.locator('span').innerText(),gross);
    assert.equal(await prices.locator('label[for=glFinalCost]').innerText(),label);
    assert.deepEqual(await one.page.locator('.gl-load-kpi strong').allTextContents(),amounts);
    assert.equal(await notes.inputValue(),'Check the cartons');
    assert.equal(await fx.inputValue(),'1680');
    assert.match(await prices.locator('#glSavedFx').textContent(),/168,000 IQD/);
    assert.equal(await cost.inputValue(),'');
  }
  assert.equal(updates.length,0);
  await save();
  assert.deepEqual(updates,[{id:L54,notes:'Check the cartons'}]);
  await openSettings();
  await save();
  assert.equal(updates.length,1,'An untouched form sends no update');
  await openSettings();
  await fx.fill('١٦٨٠٫٠٠');
  await save();
  assert.equal(updates.length,1,'Formatting a saved rate differently sends no update');
  await openSettings();
  await cost.fill('0');
  await name.fill('Sample carrier');
  await fx.fill('1600');
  await prices.locator('#glSavedFx').getByText('Manual rate for this load only').waitFor();
  assert.match(await prices.locator('#glSavedFx').textContent(),/160,000 IQD/);
  assert.equal(await prices.locator('label[for=glFx]').innerText(),'IQD per USD');
  assert.equal(await prices.locator('[data-cr-type="SHEIN"]').isVisible(),false);
  await prices.locator('summary').click();
  await prices.getByLabel('SHEIN', {exact:true}).fill('1.37');
  await save();
  assert.equal(updates.length,2);
  assert.deepEqual(updates[1],{id:L54,carrier_name:'Sample carrier',fx_iqd_per_usd:'1600',expected_fx_iqd_per_usd:1680,final_cost_usd:'0',
    carrier_rates:{SHEIN:'1.37','E.L.C':'3','C.O.S':'3',IHERB:'8','CAR PART':'3'}});
  await openSettings();
  verify=false;
  await cost.fill('12.34');
  await prices.evaluate(form=>{form.requestSubmit();form.requestSubmit();});
  await prices.locator('[role=alert]:visible').waitFor();
  assert.equal(updates.length,3);
  assert.deepEqual(updates[2],{id:L54,final_cost_usd:'12.34'});
  assert.equal(await cost.inputValue(),'12.34');
  assert.ok(await prices.locator('button[type=submit]').isEnabled());
  await prices.locator('[data-close]').click();
  console.log('Translated freight settings preserve drafts, require the right load receipt and submit only changed fields.');
  assert.deepEqual(one.errors, []);
  await one.context.close();
  // A driver has a single tool: it needs no second tap.
  const driver = await staffPage(browser, { tab: 'loads-erbil', overrides: {
    'fn:staff-auth-verify': { authorized: true, staff: { ...staffProfile(), role: 'driver' } },
    'fn:cargo-loads': (url, request) => {
      const data = cargoLoadsMock(url, request);
      if (data.can) data.can = { role: 'driver', money: false, rates: false, origins: [], dubai: false, erbil: false, deliver: true, manage: false, register: false };
      return data;
    },
  } });
  await openLoad(driver.page, '7a1f0000-0000-4000-8000-000000000053');
  assert.deepEqual(await driver.page.locator('[data-work-load] button').evaluateAll(nodes => nodes.filter(n => n.checkVisibility()).map(n => n.textContent.trim())),
    ['گەیاندن', 'ناوەڕۆکی بار', 'داگرتنی Excel']);
  assert.deepEqual(driver.errors, []);

  // A new load with a number that is already used: the form says so while it is typed and offers that load.
  {
  const extraLoads = [{ load_code: '0', status: 'arrived', id: '7a1f0000-0000-4000-8000-000000000099' }];
  let answer = null;
  const posted = [];
  const fresh = await staffPage(browser, { tab: 'loads-dubai', overrides: { 'fn:cargo-loads': (url, request) => {
    const data = cargoLoadsMock(url, request);
    if (data.loads) data.loads = [...data.loads, ...extraLoads.map(l => ({ ...data.loads[0], ...l }))];
    return data;
  } } });
  const p = fresh.page;
  await p.route('**/functions/v1/cargo-loads**', route => {
    const request = route.request();
    if (request.method() !== 'POST' || request.postDataJSON()?.action !== 'create_load') return route.fallback();
    posted.push(request.postDataJSON().data?.load_code ?? request.postDataJSON().load_code);
    const [status, json] = typeof answer === 'function' ? answer(request.postDataJSON().data) : answer;
    return route.fulfill({ status, json, headers: { 'access-control-allow-origin': '*' } });
  });
  await p.locator('[data-new-load]').click();
  const form = p.locator('#glModal'), number = form.locator('#glNewCode'), save = form.locator('[data-save]'), offer = form.locator('[data-open-used]'), note = form.locator('[data-used]');
  const coloured = () => form.locator('.btn.primary:visible').evaluateAll(nodes => nodes.map(n => n.innerText.replace(/\s+/g, ' ').trim()));
  const tidy = async locator => (await locator.innerText()).replace(/\s+/g, ' ').trim();
  assert.equal(await number.inputValue(), '55');
  assert.deepEqual([await coloured(), await tidy(note)], [['کردنەوە'], '']);
  for (const [text, code, where] of [['53', '53', 'گەیشتە هەولێر'], [' 54 ', '54', 'وەرگرتن لە دوبەی'], ['\u0665\u0663', '53', 'گەیشتە هەولێر'], ['0', '0', 'گەیشتە هەولێر'], ['48-52', '48-52', 'داخراو']]) {
    await number.fill(text);
    assert.deepEqual([await coloured(), await tidy(note)], [['کردنەوەی بار ' + code], 'ئەم ژمارەی بارە پێشتر هەیە. ' + where], text);
    assert.equal(await offer.locator('bdi').getAttribute('dir'), 'ltr');
    assert.equal(await number.getAttribute('aria-invalid'), 'true');
  }
  for (const text of ['00', '5', '', '2028']) {
    await number.fill(text);
    assert.deepEqual([await coloured(), await tidy(note), await number.getAttribute('aria-invalid')], [['کردنەوە'], '', null], 'Free: ' + text);
  }
  await number.fill('53');
  await form.locator('#glNewRoute').selectOption('dubai/air');
  assert.deepEqual([await coloured(), await tidy(note)], [['کردنەوە'], ''], 'Another route brings its own free number');
  assert.deepEqual(posted, []);
  // Opened by somebody else a moment ago: the server refuses the number and names the load that has it.
  const problem = form.locator('[data-create-error]'), list = form.locator('[data-review-list]');
  const taken = load => [409, { error: 'This load number is already used.', code: 'load_exists', load }];
  await number.fill('77');
  answer = taken({ id: L54, load_code: '77', status: 'receiving', origin: 'dubai', mode: 'land' });
  await save.click();
  await offer.waitFor();
  assert.deepEqual([await coloured(), await tidy(note), posted.length], [['کردنەوەی بار 77'], 'ئەم ژمارەی بارە پێشتر هەیە. وەرگرتن لە دوبەی', 1]);
  assert.deepEqual([await problem.isVisible(), await list.isVisible()], [false, false], 'Said once');
  assert.deepEqual(await number.evaluate(el => [el === document.activeElement, el.selectionStart, el.selectionEnd]), [true, 0, 2], 'Ready for another number');
  await number.fill('78');
  assert.deepEqual([await coloured(), await tidy(note), await number.getAttribute('aria-invalid')], [['کردنەوە'], '', null]);
  // The server cannot say which load it is: the words and the way to the list.
  answer = taken(null);
  await save.click();
  await problem.filter({ hasText: 'ئەم ژمارەی بارە پێشتر هەیە.' }).waitFor();
  assert.deepEqual([await coloured(), await tidy(note), await list.isVisible(), await number.evaluate(el => el === document.activeElement)], [['کردنەوە'], '', true, true]);
  // Letters that a load number cannot have are refused here; Kurdish digits are the same number.
  await number.fill('بار');
  assert.equal(await problem.isVisible(), false);
  await save.click();
  await problem.filter({ hasText: 'پیتی ئینگلیزی' }).waitFor();
  assert.equal(posted.length, 2);
  await number.fill('\u0661/a');
  answer = [400, { error: 'Load number may use letters, digits, space ( ) / + -' }];
  await save.click();
  await problem.filter({ hasText: 'پیتی ئینگلیزی' }).waitFor();
  assert.equal(posted.at(-1), '1/a');
  await number.fill('53');
  for (const [code, wrong] of [['ar', /[پچڤڕڵۆێەکگژی]/], ['en', /[\u0600-\u06ff]/], ['ckb', null]]) {
    await setSiteLanguage(p, code);
    if (wrong) await p.waitForFunction(source => !new RegExp(source).test([...document.querySelectorAll('#glModal :is(label,p,h2,.btn,[data-used])')].map(el => el.innerText).join(' ')), wrong.source);
    for (const px of [390, 320]) {
      await p.setViewportSize({ width: px, height: 844 });
      assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('.gl-modal,.gl-modal *')].filter(el => el.clientWidth && el.scrollWidth - el.clientWidth > 1 && !el.matches('select')).map(el => [el.tagName, el.className])), [], code + ' at ' + px);
    }
  }
  await offer.click();
  await p.locator('[data-work-load]').waitFor();
  assert.equal(await form.count(), 0);
  // The load is open but its page cannot be read: staff are told, although the form is gone.
  await p.locator('.gl-back').click();
  await p.locator('[data-new-load]').click();
  await number.fill('78');
  await p.route('**/functions/v1/cargo-loads?view=load&**', route => route.fulfill({ status: 500, json: { error: 'Internal server error' }, headers: { 'access-control-allow-origin': '*' } }));
  answer = data => [200, { ok: true, load: { id: data.client_load_id, load_code: data.load_code, origin: data.origin, mode: data.mode, fx_iqd_per_usd: data.fx_iqd_per_usd ?? data.expected_fx_iqd_per_usd } }];
  await save.click();
  await p.locator('#view [role=alert] [data-retry]').waitFor();
  assert.equal(await form.count(), 0);
  assert.deepEqual(fresh.errors, []);
  }
  console.log('Cargo layout, dispatch times, filters, role boundaries, slow navigation, the page of one load, a used load number and warehouses passed.');
} finally {
  await browser.close();
}
