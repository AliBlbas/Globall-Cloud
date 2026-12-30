// The customer's pages: six in the menu, one card per load, one page for each load.
// The browser, the page files and the clicks are real; the account behind them is a sample.
import assert from 'node:assert/strict';
import { launchStaffBrowser, onlySiteGet, setSiteLanguage } from './harness/staff-page.mjs';
import { customerPayload, installMocks, seedSession } from './harness/mock-supabase.mjs';

const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const browser = await launchStaffBrowser();
const pages = [];

async function portal({ data = customerPayload(), width = 390, height = 844, hash = '#overview', post, signedIn = true } = {}) {
  const context = await browser.newContext({
    baseURL, viewport: { width, height }, hasTouch: true, isMobile: width <= 600,
    reducedMotion: 'reduce', serviceWorkers: 'block', timezoneId: 'Asia/Baghdad',
  });
  await context.route('**/*', onlySiteGet(baseURL));
  await context.routeWebSocket('**/*', () => {});
  if (signedIn) await seedSession(context, 'customer');
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const live = { data, posts: [], reads: 0 };
  await installMocks(page, { role: 'customer', overrides: { 'fn:customer-self': (url, request) => {
    if (request.method() !== 'POST') { live.reads += 1; return live.data; }
    const body = request.postDataJSON();
    live.posts.push(body);
    return post?.(body, live) || { ok: true };
  } } });
  await page.goto('/' + hash);
  await page.locator(signedIn ? '.view:visible' : '#authView:visible').waitFor();
  const opened = { context, page, live, errors };
  pages.push(opened);
  return opened;
}
const view = page => page.evaluate(() => document.querySelector('.view:not([hidden])')?.dataset.view);
// Open an address and wait until the portal has answered it: the page before it can have the same name.
const go = async (page, hash, name = hash) => {
  await page.evaluate(value => {
    if (location.hash === '#' + value) return;
    window.portalAnswered = false;
    window.addEventListener('hashchange', () => { window.portalAnswered = true; }, { once: true });
    location.hash = value;
  }, hash);
  await page.waitForFunction(want => window.portalAnswered !== false && document.querySelector('.view:not([hidden])')?.dataset.view === want, name);
};
const words = async locator => (await locator.textContent()).replace(/[\u2066-\u2069\u200e\u200f]/g, '').replace(/\s+/g, ' ').trim();
// All words of a page except the customer's own name.
const english = (page, name) => page.locator(`.view[data-view="${name}"]`).evaluate(node => {
  const copy = node.cloneNode(true);
  copy.querySelector('#greetName')?.remove();
  return copy.textContent.replace(/\s+/g, ' ');
});
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const done = async ({ context, errors }) => { assert.deepEqual(errors, []); await context.close(); };

const line = (load, id, extra = {}) => ({
  id, load_id: load, load_code: load, load_status: 'arrived', origin: 'dubai', mode: 'land', billing_unit: 'kg', stage: 'erbil',
  gc_code: 'GC-1005', item_type: id.toUpperCase(), boxes: 2, pieces: 0, dubai_weight_kg: null, weight_kg: 10, cbm: null,
  rate_usd_per_kg: 1.5, amount_usd: 15, amount_iqd: 25200, fx_iqd_per_usd: 1680, payment_status: 'unpaid',
  dubai_received_dates: ['2026-12-02'], shipped_at: '2026-12-05T06:00:00Z', erbil_arrived_at: '2026-12-09T08:00:00Z', delivered_at: null,
  dubai_photos: [], erbil_photos: [], dubai_photo_count: 0, erbil_photo_count: 0, created_at: '2026-12-02T08:00:00Z', ...extra,
});
const inDubai = { stage: 'dubai', load_status: 'receiving', weight_kg: null, amount_usd: null, amount_iqd: null, rate_usd_per_kg: null, shipped_at: null, erbil_arrived_at: null };
const onRoad = { ...inDubai, stage: 'shipped', load_status: 'shipped', shipped_at: '2026-12-05T06:00:00Z' };
const handed = { stage: 'delivered', delivered_at: '2026-12-10T12:00:00Z' };
const only = cargo_lines => ({ ...customerPayload(), cargo_lines, shipments: [], receipts: [], invoices: [], prealerts: [] });

try {
  {
    const run = await portal({hash:'#requests', width:320, post:(body,live) => {
      if (body.action === 'request_quote') {
        if (live.posts.filter(row=>row.action==='request_quote').length === 1) return {ok:true};
        return {ok:true, request:{id:'12345678-1234-4567-8910-123456780012'}};
      }
      return {ok:true};
    }});
    const {page,live} = run;
    const q = id=>page.locator('#'+id);
    const pick = mode=>page.locator('[data-request-mode="'+mode+'"]');
    const submissions = ()=>live.posts.filter(row=>row.action==='request_quote');
    await q('requestForm').waitFor();
    assert.equal(await q('rateForm').isVisible(),false);
    await q('reqDescription').fill('Two suitcases');
    await q('reqWeight').fill('3');
    await q('reqItems').fill('1.5');
    await q('sendRequest').click();
    assert.equal(await page.evaluate(()=>document.activeElement?.id),'reqItems');
    assert.equal(submissions().length,0);
    await q('reqItems').fill('2');
    await pick('track').click();
    await q('preNums').fill('JTE1123456789');
    await pick('quote').click();
    await q('rateForm').waitFor();
    assert.equal(await q('requestForm').isVisible(),false);
    await q('askQuote').click();
    assert.equal(await q('reqType').inputValue(),'quote');
    for (const lang of ['ar','en','ckb']) {
      await setSiteLanguage(page,lang);
      assert.equal(await pick('quote').getAttribute('aria-pressed'),'true');
      assert.equal(await q('reqDescription').inputValue(),'Two suitcases');
      assert.ok(await fits(page),'request forms fit a narrow phone in '+lang);
      assert.equal(await page.locator('#requestChoices [aria-pressed="true"]').count(),1);
    }
    await pick('track').click();
    assert.equal(await q('preNums').inputValue(),'JTE1123456789');
    await pick('shipment').click();
    assert.equal(await q('reqType').inputValue(),'shipment');
    await q('requestForm').evaluate(form=>{form.requestSubmit(); form.requestSubmit();});
    await page.locator('#requestMsg.is-error').waitFor();
    assert.equal(submissions().length,1);
    assert.equal(submissions()[0].data.request_type,'shipment');
    assert.match(submissions()[0].data.submission_id,/^[a-f0-9-]{36}$/);
    assert.equal(await q('reqDescription').inputValue(),'Two suitcases');
    await q('sendRequest').click();
    await page.locator('#requestMsg.is-success').waitFor();
    assert.equal(submissions().length,2);
    assert.deepEqual(submissions()[1].data,submissions()[0].data,'retries have a stable identity');
    assert.equal(await q('reqDescription').inputValue(),'');
    await pick('quote').click();
    await q('reqDescription').fill('New sample');
    await q('reqWeight').fill('4');
    await q('sendRequest').click();
    await page.waitForFunction(()=>document.querySelector('#reqDescription').value==='');
    assert.equal(submissions()[2].data.request_type,'quote');
    assert.notEqual(submissions()[2].data.submission_id,submissions()[1].data.submission_id);
    await done(run);
    console.log('✓ switching tasks preserves both drafts, double tap and lost reply use one reference, and the next submission has a new one');
  }
  {
    const run=await portal(), {page}=run;
    const more=page.locator('.tabbar [data-open-sidebar]');
    for (const lang of ['ckb','ar','en']) {
      await setSiteLanguage(page,lang);
      assert.equal(await page.locator('#sidebar').getAttribute('aria-hidden'),'true');
      assert.equal(await page.locator('#sidebar[inert]').count(),1);
      await page.locator('.skip-link').focus();
      for (let step=0;step<12;step++) {
        await page.keyboard.press('Tab');
        assert.ok(!await page.evaluate(()=>!!document.activeElement.closest('#sidebar')),lang+' hidden menu');
      }
      await more.click();
      assert.equal(await more.getAttribute('aria-expanded'),'true');
      assert.ok(await page.locator('#sidebar [data-close-sidebar]').evaluate(el=>document.activeElement===el));
      await page.keyboard.press('Escape');
      assert.equal(await more.getAttribute('aria-expanded'),'false');
      assert.ok(await more.evaluate(el=>document.activeElement===el));
    }
    await more.click();
    await page.setViewportSize({width:1366,height:844});
    await page.waitForFunction(()=>!document.querySelector('#sidebar').hasAttribute('inert') && document.querySelector('.scrim').hidden);
    assert.equal(await page.locator('#sidebar').getAttribute('aria-hidden'),null);
    assert.equal(await page.locator('#appView .shell[inert]').count(),0);
    await page.setViewportSize({width:768,height:844});
    await page.locator('#sidebar[inert]').waitFor({state:'attached'});
    await page.locator('.menu-btn').click();
    await page.locator('#sidebar [data-nav="requests"]').click();
    await page.locator('#sidebar[inert]').waitFor({state:'attached'});
    await page.locator('[data-view="requests"]:visible').waitFor();
    await done(run);
    console.log('✓ Customer drawer: inert when hidden, focus returns on Escape, resizes without trapping the workspace in three languages');
  }
  // --- The menu and the addresses of the pages that went away -------------------------------------------------
  {
    const run = await portal({ width: 1280 }), { page } = run;
    assert.deepEqual(await page.locator('#sidebar .side-nav a').evaluateAll(all => all.map(a => a.dataset.nav)),
      ['overview', 'shipments', 'requests', 'finance', 'messages', 'settings']);
    assert.deepEqual(await page.locator('#sidebar .side-nav a > span').allTextContents(),
      ['سەرەکی', 'بارەکانم', 'باری نوێ', 'پارە و پسووڵە', 'پەیامەکان', 'ڕێکخستنەکان']);
    assert.equal(await words(page.locator('#sidebar [data-count="shipments"]')), '5');
    for (const [old, now] of Object.entries({
      cargo: 'shipments', shipmentsSection: 'shipments', warehouse: 'shipments', documents: 'finance', records: 'finance', payments: 'finance',
      newRequest: 'requests', support: 'messages', activity: 'notifications', portal: 'overview', 'nothing-here': 'overview',
      constructor: 'overview', '%E0%A4%A': 'overview',
    })) {
      await go(page, 'settings');
      await go(page, old, now);
    }
    for (const gone of ['cargo', 'warehouse', 'documents']) assert.equal(await page.locator(`.view[data-view="${gone}"]`).count(), 0, gone);
    assert.equal(await page.locator('#drawer').count(), 0, 'a load opens as a page, not as a drawer over one');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.deepEqual(await page.locator('.tabbar span').allTextContents(), ['سەرەکی', 'بارەکانم', 'باری نوێ', 'پارە', 'زیاتر']);
    await setSiteLanguage(page, 'en');
    assert.deepEqual(await page.locator('.tabbar span').allTextContents(), ['Home', 'My shipments', 'New shipment', 'Payments', 'More']);
    await done(run);
    console.log('✓ six pages in the menu, five in the bottom bar, and every old address still opens the right page');
  }

  // --- Home ---------------------------------------------------------------------------------------------------
  {
    const run = await portal(), { page, live } = run;
    const cards = page.locator('#homeLoads .load-card');
    await cards.first().waitFor();
    assert.equal(await cards.count(), 2);
    assert.equal(await page.locator('#copyPurchase').getAttribute('data-copy'), 'GC-1005');
    assert.equal(await words(page.locator('#purchaseName')), 'GC-1005');
    assert.equal(await words(page.locator('#kpiShipments')), '5');
    assert.match(await words(page.locator('#kpiDue')), /2,790 USD/);
    const first = cards.first();
    assert.equal(await first.getAttribute('data-load'), 'load/L53');
    const text = await words(first);
    for (const part of ['SHEIN', 'بار 53', '4 کارتۆن', 'گەیشتە هەولێر', '9 کانوونی یەکەم 2026', 'چۆنی وەردەگریت؟ هەڵیبژێرە']) assert.ok(text.includes(part), part + ' in ' + text);
    assert.ok(!text.includes('گەیەنرا'), 'goods still waiting in Erbil make the load not delivered');
    assert.deepEqual(await first.locator('.load-steps li').allTextContents(), ['دوبەی', 'لە ڕێگا', 'هەولێر', 'لای تۆ']);
    assert.deepEqual(await first.locator('.load-steps li').evaluateAll(all => all.map(li => li.className)), ['done', 'done', 'now', '']);
    assert.equal(await page.locator('.home-needs').isVisible(), false, 'the bottom bar already has these on a phone');
    assert.equal(live.posts.length, 0, 'no detail is read before a tap');
    assert.equal(await page.locator('link[href*="erbil-choices"]').count(), 0);

    await setSiteLanguage(page, 'ar');
    assert.match(await words(first), /الشحنة 53.*4 .*وصلت إلى أربيل.*كيف تستلمها؟ اختر/);
    assert.deepEqual(await first.locator('.load-steps li').allTextContents(), ['دبي', 'في الطريق', 'أربيل', 'عندك']);
    await setSiteLanguage(page, 'en');
    assert.match(await words(first), /Load 53.*4 cartons.*Arrived in Erbil.*9 December 2026.*How will you receive it\? Choose/i);
    assert.doesNotMatch(await english(page, 'overview'), /[\u0600-\u06ff]/, 'nothing stays in Kurdish');
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(await fits(page), 'home overflows at ' + width);
    }
    assert.equal(await page.locator('.home-needs').isVisible(), true);
    await done(run);
    console.log('✓ home: the code, two loads with the one that needs an answer first, and what is owed');
  }
  {
    const run = await portal({ data: only([]) }), { page } = run;
    const empty = page.locator('#homeLoads .empty');
    await empty.waitFor();
    assert.match(await words(empty), /هێشتا هیچ بارێکت نییە/);
    assert.equal(await empty.locator('a').getAttribute('href'), '#requests');
    assert.equal(await page.locator('#allLoads').isVisible(), false);
    await go(page, 'shipments');
    assert.equal(await page.locator('#whereStrip').isVisible(), false);
    assert.equal(await page.locator('#shipmentList .empty a[href="#requests"]').count(), 1);
    await done(run);
    console.log('✓ a new customer is told the next step instead of seeing empty boxes');
  }

  // --- My loads -----------------------------------------------------------------------------------------------
  {
    const run = await portal({ hash: '#shipments' }), { page } = run;
    const cards = page.locator('#shipmentList .load-card');
    await cards.first().waitFor();
    const keys = () => cards.evaluateAll(all => all.map(card => card.dataset.load));
    const s = customerPayload().shipments.map(shipment => 'shipment/' + shipment.id);
    assert.deepEqual(await keys(), ['load/L53', 'load/LCN1', 'load/L54', s[0], s[1], s[2], 'receipt/r1']);
    assert.deepEqual(await page.locator('#shipmentList > h2').allTextContents(), ['بارەکانی پێشوو', 'پسوولەکانی کۆگا']);
    const tile = key => page.locator(`#whereStrip [data-shipment-filter="${key}"]`);
    for (const [key, count, name] of [['all', '5', 'هەموو'], ['dubai', '2', 'لە کۆگا'], ['road', '1', 'لە ڕێگا'], ['erbil', '2', 'لە هەولێر']]) {
      assert.equal(await words(tile(key)), `${count} ${name}`.trim());
      await tile(key).click();
      assert.equal(await tile(key).getAttribute('aria-pressed'), 'true');
      if (key !== 'all') assert.equal(await cards.count(), Number(count), key + ': the number on the tile is the number of cards');
    }
    assert.deepEqual(await keys(), ['load/L53', 'load/LCN1']);
    await tile('all').click();
    assert.equal(await page.locator('#shipmentSearch').isVisible(), false, 'seven cards need no search');
    assert.match(await words(page.locator('#prealertStrip')), /2.*چاوەڕ/);
    await page.locator('#prealertStrip').click();
    await page.locator('.view[data-view="requests"] #prealertCard').waitFor();
    assert.equal(await page.locator('.view[data-view="requests"] .card').first().getAttribute('id'), 'prealertCard', 'tracking numbers come first');
    await go(page, 'shipments');
    const receipt = await words(page.locator('[data-load="receipt/r1"]'));
    assert.match(receipt, /24 کارتۆن/);
    assert.equal(await page.locator('[data-load="receipt/r1"] .load-steps').count(), 0, 'a receipt proves a day, not a place now');
    assert.match(await words(page.locator(`[data-load="${s[0]}"] .load-note`)), /ناوەندی دوبەی/, 'the names of our places are translated');
    await setSiteLanguage(page, 'en');
    assert.doesNotMatch(await english(page, 'shipments'), /[\u0600-\u06ff]/, 'nothing in the list stays in Kurdish');
    await setSiteLanguage(page, 'ar');
    assert.doesNotMatch(await english(page, 'shipments'), /[ێۆەڕڵڤگپچژ]/, 'nor in Arabic');
    await setSiteLanguage(page, 'ckb');
    await done(run);
    console.log('✓ my loads: one card per load, counters that filter, earlier loads and receipts under their own heading');
  }
  {
    const many = Array.from({ length: 9 }, (_, i) => line('D-' + (100 + i), 'item' + i, i === 4 ? { local_delivery: { state: 'carrier', carrier: 'Demo', tracking: 'TRK-77' }, erbil_choice: 'forward' } : {}));
    const run = await portal({ data: only(many), hash: '#shipments' }), { page } = run;
    const cards = page.locator('#shipmentList .load-card'), search = page.locator('#shipmentSearch');
    await search.waitFor();
    for (const [query, count] of [['D-104', 1], ['d ١٠٤', 1], ['بار D-104', 1], ['ITEM7', 1], ['trk77', 1], ['هەولێر', 9], ['نییە لێرە', 0]]) {
      await search.fill(query);
      await page.waitForFunction(n => document.querySelectorAll('#shipmentList .load-card').length === n, count);
    }
    assert.match(await words(page.locator('#shipmentList .empty')), /هیچ بارێک/);
    // The search stays while a load is opened from it. "All my loads" on another page means all of them.
    await search.fill('D-104');
    await page.locator('[data-shipment-filter="erbil"]').click();
    await cards.locator('.load-open').click();
    await page.locator('.view[data-view="load"]:visible').waitFor();
    await page.goBack();
    await cards.first().waitFor();
    assert.equal(await search.inputValue(), 'D-104');
    assert.equal(await cards.count(), 1);
    await go(page, 'overview');
    await page.locator('#allLoads').click();
    await page.waitForFunction(() => document.querySelectorAll('#shipmentList .load-card').length === 9).catch(() => assert.fail('all my loads shows every load again'));
    assert.equal(await search.inputValue(), '');
    assert.equal(await page.locator('[data-shipment-filter="all"]').getAttribute('aria-pressed'), 'true');
    await done(run);
    console.log('✓ the search field appears from nine loads and reads every keyboard’s digits');
  }

  // --- What a card says about a load with goods in different states -------------------------------------------
  {
    const cartons = (expected, in_erbil) => ({ expected, labelled: expected, in_erbil, delivered: 0, available: true });
    const data = only([
      line('WEIGHED', 'w1', { dubai_weight_kg: 19.75, cartons: cartons(2, 0) }),
      line('READY', 'r1', { cartons: cartons(3, 3), erbil_choice:'forward', warehouse_ready:true }),
      line('PHOTO', 'p1', { weight_kg: null, amount_usd: null, cartons: cartons(3, 0) }),
      line('PART', 'a1', { cartons: cartons(100, 98) }),
      line('MIXED', 'm1', { cartons: cartons(1, 1) }), line('MIXED', 'm2', { ...onRoad, load_status: 'arrived' }), line('MIXED', 'm3', handed),
      line('PACKED', 'k1', { packed_parcels: 7, packed_cartons: 1, cartons: cartons(1, 0) }),
      line('UNLOAD', 'u1', { ...onRoad, load_status: 'arrived' }),
      line('ROAD', 'o1', { ...onRoad, origin: 'china', dubai_weight_kg: 12.75 }),
      line('DUBAI', 'd1', { ...inDubai, dubai_weight_kg: 0 }),
      line('GONE', 'g1', handed), line('GONE', 'g2', handed),
      line('BACK', 'b1', { local_delivery: { state: 'returned', carrier: 'Demo', tracking: 'T9' }, erbil_choice: 'forward' }),
      line('SENT', 's1', { erbil_choice: 'forward' }),
    ]);
    data.shipments = [{ ...customerPayload().shipments[0], id: 'c1', tracking_id: 'GC-2026-CUSTOMS1', status: 'customs', operational_status: 'customs', current_step_index: 3 }];
    const run = await portal({ data, hash: '#shipments' }), { page } = run;
    await page.locator('#shipmentList .load-card').first().waitFor();
    const card = code => page.locator(`#shipmentList [data-load="load/${code}"]`);
    const expect = async (code, says, never = []) => {
      const text = await words(card(code));
      for (const part of [says].flat()) assert.ok(text.includes(part), `${code}: "${part}" in "${text}"`);
      for (const part of never) assert.ok(!text.includes(part), `${code}: no "${part}" in "${text}"`);
    };
    const ready = 'ئامادەیە بۆ گەیاندن', checks = 'چاوەڕێی پشکنین', part = 'بەشێکی کاڵاکەت گەیشتووە', measuring = 'چاوەڕێی تەواوکردنی پشکنینی کۆگا';
    await expect('WEIGHED', ['گەیشتە هەولێر', '9 کانوونی یەکەم 2026','سکانی کارتۆنەکان تەواو نەبووە'], [checks, ready]);
    await expect('READY', ['گەیشتە هەولێر', ready]);
    await expect('PHOTO', ['گەیشتە هەولێر', measuring], [ready]);
    await expect('PART', [part, '98 / 100', '2 ' + checks], [ready]);
    await expect('MIXED', [part, 'M1 · M2', '4 کارتۆن'], [ready, 'گەیەنرا', 'M3']);
    await expect('PACKED', ['چاوەڕێی پشکنین لە هەولێر'], [ready]);
    await expect('UNLOAD', ['چاوەڕێی پشکنین لە هەولێر', 'چاوەڕێی دابەزاندن و کێشانە'], [ready]);
    await expect('ROAD', ['لە ڕێگایە بۆ هەولێر', 'لە چین بەڕێکەوت 5 کانوونی یەکەم 2026', 'چین']);
    await expect('DUBAI', ['لە کۆگای دوبەی', 'گەیشتە کۆگا 2 کانوونی یەکەم 2026']);
    await expect('GONE', ['گەیەنرا', '10 کانوونی یەکەم 2026', 'G1 · G2']);
    await expect('BACK', ['گەڕایەوە بۆ هەولێر', 'هەڵیبژێرە']);
    await expect('SENT', ['گەیشتە هەولێر', 'داوای ناردن کراوە'], ['هەڵیبژێرە']);
    const customs = await words(page.locator('#shipmentList [data-load="shipment/c1"]'));
    assert.ok(customs.includes('لە ڕێگایە بۆ هەولێر') && !customs.includes('گومرگ'), customs);
    const order = await page.locator('#shipmentList .load-card').evaluateAll(all => all.map(node => !!node.querySelector('[data-erbil-open]')));
    assert.equal(order.lastIndexOf(true) + 1, order.filter(Boolean).length, 'loads that need an answer come first');
    assert.equal(await card('GONE').locator('.load-steps li.done').count(), 4);
    const facts=page.locator('#loadBody');
    await go(page,'load/DUBAI','load');
    assert.match(await words(facts), /چاوەڕێی کێشان/);
    assert.doesNotMatch(await words(facts), /\b0 kg|کێشی سەرەتایی/);
    await go(page,'load/WEIGHED','load');
    assert.match(await words(facts), /کێش 10 kg/);
    assert.doesNotMatch(await words(facts), /19\.75|کێشی سەرەتایی/);
    await go(page,'load/ROAD','load');
    for(const [lang,label] of [['ckb','کێشی سەرەتایی'],['ar','الوزن الأولي'],['en','Origin weight']]) {
      await setSiteLanguage(page,lang);
      await facts.getByText(label,{exact:true}).first().waitFor();
      assert.match(await words(facts), /12\.75 kg/);
      assert.equal(await facts.locator('a[href="#finance"]').count(),0,'Origin weight alone does not make an invoice');
      assert.ok(await fits(page));
    }
    await done(run);
    console.log('✓ a card never says more than Erbil has recorded: weighed, scanned, partly there, still packed or not unloaded');
  }

  // --- One load -----------------------------------------------------------------------------------------------
  {
    const run = await portal({ hash: '#shipments' }), { page, live } = run;
    const card = page.locator('#shipmentList [data-load="load/L54"]');
    await card.waitFor();
    // In the middle of the screen, so that the click itself moves nothing.
    await card.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
    const before = await card.evaluate(node => node.getBoundingClientRect().top);
    const samePlace = why => page.waitForFunction(top => Math.abs(document.querySelector('#shipmentList [data-load="load/L54"]').getBoundingClientRect().top - top) < 3, before)
      .catch(() => assert.fail(why));
    await card.locator('.load-open').click();
    await page.locator('.view[data-view="load"]:visible').waitFor();
    assert.equal(new URL(page.url()).hash, '#load/L54');
    assert.equal(await words(page.locator('#viewTitle')), 'بار 54');
    assert.equal(await page.locator('#sidebar [data-nav="shipments"]').getAttribute('aria-current'), 'page');
    assert.equal(await page.evaluate(() => scrollY), 0);
    await page.goBack();
    await card.waitFor();
    await samePlace('back returns to the same place in the list');
    // Another load arrives while this one is open: the list grows above the card that was left.
    await card.locator('.load-open').click();
    await page.locator('.view[data-view="load"]:visible').waitFor();
    const account = live.data;
    live.data = { ...account, cargo_lines: [line('NEW', 'n1'), ...account.cargo_lines] };
    await page.locator('[data-reload]').first().evaluate(button => button.click());
    await page.waitForFunction(() => document.querySelector('#sidebar [data-count="shipments"]').textContent === '6');
    await page.locator('.view[data-view="load"] .back-link').click();
    await card.waitFor();
    await samePlace('so does the link at the top of the page, also when the list has grown');
    live.data = account;
    await page.locator('[data-reload]').first().evaluate(button => button.click());
    await page.waitForFunction(() => document.querySelector('#sidebar [data-count="shipments"]').textContent === '5');

    await go(page, 'load/L53', 'load');
    const body = page.locator('#loadBody');
    const text = await words(body);
    for (const part of ['SHEIN', 'کارتۆن 4', 'دانە 31', 'کێش 14.2 kg', '$21.3', 'نەدراوە', '35,784 IQD', 'IHERB', 'کێشەیەکم هەیە']) assert.ok(text.includes(part), part + ' in ' + text);
    assert.equal(await body.locator('[data-cargo-line]').count(), 2);
    assert.equal(await body.locator('[data-cargo-line="cl3"]').getAttribute('open'), null, 'what is already delivered stays folded');
    assert.equal(await body.locator('[data-cargo-line="cl2"] details[data-photos] img').first().isVisible(), false);
    assert.equal(live.posts.filter(entry => entry.action !== 'case_count').length, 0, 'No gallery request for a closed fold');
    await body.locator('[data-cargo-line="cl2"] details[data-photos] summary').click();
    // This mock has no gallery response. Wait for the read to finish and
    // verify we retain the preview, without sending any other action.
    await body.locator('[data-cargo-line="cl2"] [data-gallery-retry]').waitFor();
    assert.equal(await body.locator('[data-cargo-line="cl2"] details[data-photos] img').count(), 5);
    assert.equal(await body.locator('a[href="#finance"]').count(), 1);
    assert.deepEqual(live.posts.filter(entry => entry.action !== 'case_count'), [
      { action:'cargo_photos', data:{item:'cl2',skip:0} },
    ]);
    await page.reload();
    await page.locator('#loadBody [data-cargo-line="cl2"]').waitFor();
    assert.equal(await view(page), 'load', 'the address survives a reload');
    for (const lang of ['ar', 'en', 'ckb']) {
      await setSiteLanguage(page, lang);
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        assert.ok(await fits(page), `${lang}: one load overflows at ${width}`);
      }
      if (lang === 'en') assert.doesNotMatch(await english(page, 'load'), /[\u0600-\u06ff]/);
    }
    for (const address of ['load/unknown', 'load', 'load/%E0%A4%A', 'shipment/nope', 'load/__proto__']) {
      await go(page, 'shipments');
      await go(page, address, 'load');
      await page.locator('#loadBody .empty').waitFor();
      assert.match(await words(page.locator('#loadBody')), /نەدۆزرایەوە/, address);
      assert.equal(await page.locator('#loadBody a[href="#shipments"]').count(), 1);
      assert.equal(await page.locator('#loadBody a[href="#messages"]').count(), 1);
    }
    await done(run);
    console.log('✓ one load has its own page and address; back returns to the same place; a load that is not there says so');
  }
  {
    // Load codes come from staff: spaces, slashes and other letters must survive the address bar.
    const run = await portal({ data: only([line('18/11 ب', 'x1')].map(row => ({ ...row, load_id: null }))), hash: '#shipments' }), { page } = run;
    await page.locator('#shipmentList .load-open').click();
    await page.locator('#loadBody [data-cargo-line="x1"]').waitFor();
    assert.match(await words(page.locator('#viewTitle')), /18\/11 ب/);
    await page.reload();
    await page.locator('#loadBody [data-cargo-line="x1"]').waitFor();
    await done(run);
  }
  {
    // A load that Erbil had to register: nobody knows the day it left, and one kind of goods came in pieces without cartons.
    const late = { shipped_at: null, dubai_received_dates: [] };
    const run = await portal({ data: only([line('ERB', 'e1', { ...late, boxes: 0, pieces: 7 }), line('ERB', 'e2', late)]), hash: '#load/ERB' }), { page } = run;
    const body = page.locator('#loadBody'), pieces = body.locator('[data-cargo-line="e1"]');
    await pieces.waitFor();
    assert.match(await words(pieces.locator('summary').first()), /^E1 7 دانە · گەیشتە هەولێر$/);
    assert.doesNotMatch(await words(pieces), /کارتۆن/);
    assert.match(await words(body.locator('[data-cargo-line="e2"] summary').first()), /^E2 2 کارتۆن · گەیشتە هەولێر$/);
    assert.deepEqual(await body.locator('.load-steps li').evaluateAll(all => all.map(li => [li.className, li.querySelector('small')?.textContent ?? ''])),
      [['done', ''], ['done', ''], ['now', '9/12'], ['', '']]);
    await done(run);
  }
  {
    // Several kinds in one carton: one line counts it, the others only name it. It is one carton.
    const kind = (id, boxes, packed_cartons, shared_cartons, extra) => line('MIX', id, { boxes, packed_cartons, shared_cartons, ...extra });
    const counts = kind('x1', 3, 1, 0), names = kind('x2', 0, 1, 1), loose = kind('x4', 1, 0, 0), gone = (packed) => kind('x5', 1, packed, 0, handed);
    for (const [lines, cartons] of [[[counts, names], 3], [[counts, names, kind('x3', 2, 2, 1)], 5], [[counts, names, loose, gone(0)], 4],
      [[counts, names, loose, kind('x6', 0, 1, 1, handed)], 4], [[loose, gone(1)], 1],
      // The line that counted a carton is handed over and other kinds are still here: how many cartons is not known, so no number is said.
      [[names, loose, gone(1)], 0], [[counts, names, gone(2)], 0]]) {
      const run = await portal({ data: only(lines), hash: '#load/MIX' }), { page } = run;
      const body = page.locator('#loadBody');
      await body.locator('.load-steps').waitFor();
      const facts = await body.locator('.load-facts').first().locator('div').evaluateAll(all => all.map(d => d.textContent.replace(/\s+/g, ' ').trim()));
      assert.deepEqual(facts.map(f => f.replace(/\s/g, '')).filter(f => f.startsWith('کارتۆن')), cartons ? ['کارتۆن' + cartons] : [], JSON.stringify(facts));
      await page.evaluate(() => { location.hash = '#cargo'; });
      const card = page.locator('#shipmentList [data-load="load/MIX"]');
      await card.waitFor();
      if (cartons) assert.match(await words(card), new RegExp('(^|\\D)' + cartons + ' کارتۆن'));
      else assert.doesNotMatch(await words(card), /کارتۆن/);
      await done(run);
    }
  }
  {
    // A shipment entered by staff and a warehouse receipt open the same kind of page.
    const data = customerPayload();
    data.documents = [{ id: 'doc1', shipment_id: data.shipments[0].id, document_type: 'invoice', title: 'packing-list.pdf', created_at: '2026-12-03T08:00:00Z' }];
    const run = await portal({ data, hash: '#shipment/' + data.shipments[0].id }), { page } = run;
    const body = page.locator('#loadBody');
    await body.locator('.load-steps').waitFor();
    const text = await words(body);
    for (const part of ['GC-2026-4F7A21C9', 'Electronics accessories', 'لە ڕێگایە بۆ هەولێر', '142.5 kg', 'INV-2026-0142', 'گەیشتە دوبەی', 'packing-list.pdf']) assert.ok(text.includes(part), part + ' in ' + text);
    assert.equal(await body.locator('.load-steps li').count(), 4);
    assert.equal(await body.locator('[data-open-care="new"]').getAttribute('data-target'), 'shipment/' + data.shipments[0].id);
    // Its invoices have a language table of their own. It must be right after a change and on a first visit.
    const foreign = { ar: /[ێۆەڕڵڤگپچژ]/, en: /[\u0600-\u06ff]/ };
    const whole = async lang => {
      await page.waitForFunction(code => document.documentElement.lang === code && document.querySelector('#loadBody [data-fold="invoices"] summary'), lang);
      const says = await words(body);
      assert.doesNotMatch(says, foreign[lang], lang + ': ' + says);
    };
    for (const lang of ['ar', 'en', 'ar']) {
      await setSiteLanguage(page, lang);
      await whole(lang);
      await page.reload();
      await whole(lang);
    }
    await setSiteLanguage(page, 'ckb');
    await go(page, 'receipt/r1', 'load');
    assert.match(await words(body), /860 kg/);
    await done(run);
    console.log('✓ staff shipments and warehouse receipts open the same kind of page');
  }

  // --- Choosing how to receive a load ------------------------------------------------------------------------
  {
    const run = await portal({ post: ({ action, data }) => action === 'erbil_choice' && { ok: true, available: true, item: data.item, code: 'L53',
      version: '1', ready: true, assigned: false, goods: 'SHEIN', lines: 1, expected: 4, scanned: 4, current: null, held: [] } }), { page, live } = run;
    await page.locator('#homeLoads [data-load="load/L53"] [data-erbil-open]').click();
    await page.locator('.view[data-view="load"]:visible').waitFor();
    const trigger = page.locator('#loadBody [data-onward="cl2"]');
    // The panel opens, its file arrives, then it asks. The form is there once the answer has come.
    await page.locator('#loadBody [data-journey-body] form').waitFor();
    assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('#loadBody [data-onward]').count(), 1, 'one choice for the whole load');
    const asked = live.posts.filter(entry => entry.action !== 'case_count');
    assert.equal(asked.length, 1, 'one tap reads one detail');
    assert.equal(asked[0].data.item, 'cl2');
    await trigger.click();
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
    // The load goes away while its page is open: nothing of it stays.
    live.data = { ...live.data, cargo_lines: live.data.cargo_lines.filter(row => row.load_id !== 'L53') };
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.locator('[data-reload]').first().evaluate(button => button.click());
    await page.locator('#loadBody .empty').waitFor();
    assert.equal(await page.locator('#loadBody [data-cargo-line]').count(), 0);
    await done(run);
    console.log('✓ the button on a card opens the choice on the load’s page with one read, and a load that goes away leaves nothing behind');
  }

  // One kind of goods leaves the load (staff moved it): it leaves the open page too.
  {
    const run = await portal({ hash: '#load/L53' }), { page, live } = run;
    await page.locator('#loadBody [data-cargo-line="cl3"]').waitFor({ state: 'attached' });
    live.data = { ...live.data, cargo_lines: live.data.cargo_lines.filter(row => row.id !== 'cl3') };
    await page.locator('[data-reload]').first().evaluate(button => button.click());
    await page.waitForFunction(() => !document.querySelector('#loadBody [data-cargo-line="cl3"]'));
    assert.deepEqual(await page.locator('#loadBody [data-cargo-line]').evaluateAll(all => all.map(node => node.dataset.cargoLine)), ['cl2']);
    assert.doesNotMatch(await words(page.locator('#loadBody')), /IHERB/);
    await done(run);
  }

  // A link to a load, opened before signing in: nothing is read or shown until the customer has signed in.
  {
    const run = await portal({ hash: '#load/L53', signedIn: false }), { page, live } = run;
    assert.equal(await page.locator('#appView').isVisible(), false);
    assert.equal(await page.locator('#loadBody').textContent(), '');
    assert.equal(live.reads + live.posts.length, 0, 'no private data is asked for');
    await page.locator('#loginId').fill('customer@example.com');
    await page.locator('#loginPassword').fill('a-long-test-password');
    await page.locator('#loginForm [type="submit"]').click();
    await page.locator('#loadBody [data-cargo-line="cl2"]').waitFor();
    assert.equal(new URL(page.url()).hash, '#load/L53');
    await done(run);
    console.log('✓ a link to a load waits for sign-in and then opens that load, and goods that left a load leave its page');
  }

  // --- Money --------------------------------------------------------------------------------------------------
  {
    const data = customerPayload();
    data.cargo_account = { lines: 3, unpriced_lines: 1, billed_usd: 312.3, paid_usd: 21, due_usd: 291.3, last_payment_on: null, payments: [] };
    const run = await portal({ data }), { page, live } = run;
    const due = await words(page.locator('#kpiDue'));
    assert.match(due, /2,790 USD/);
    assert.match(due, /\$291\.3/, 'the two accounts are shown one below the other, never added');
    await go(page, 'finance');
    assert.equal(await page.locator('.view[data-view="finance"] :is(.kpi, .card, .btn):visible').first().locator('#finDue').count(), 1, 'what is owed comes first');
    assert.equal(await page.locator('#main').evaluate(main => { main.focus(); return getComputedStyle(main).boxShadow; }), 'none', 'no frame around a page');
    assert.equal(await page.locator('#documentList').isVisible(), false);
    assert.equal(await page.locator('#podList').isVisible(), false);
    live.data = { ...data, documents: [{ id: 'doc1', document_type: 'invoice', title: 'scan.pdf', created_at: '2026-12-03T08:00:00Z' }] };
    await page.locator('[data-reload]').first().evaluate(button => button.click());
    await page.locator('#documentList:visible').waitFor();
    assert.match(await words(page.locator('#documentList')), /scan\.pdf/);
    assert.equal(await page.locator('#podList').isVisible(), false);
    // Nothing to pay is said in words, and goods without a price are not called paid.
    for (const [unpriced, says] of [[2, 'هێشتا نرخ دانەنراوە'], [0, 'هیچ نەماوە']]) {
      live.data = { ...data, invoices: [], cargo_account: { lines: 2, unpriced_lines: unpriced, billed_usd: 0, paid_usd: 0, due_usd: 0, last_payment_on: null, payments: [] } };
      await page.locator('[data-reload]').first().evaluate(button => button.click());
      await page.waitForFunction(text => document.getElementById('kpiDue').textContent === text, says);
    }
    await done(run);
    console.log('✓ money: two accounts side by side, documents only when there are any');
  }

  // --- Words the owner does not want, on every page ------------------------------------------------------------
  {
    const run = await portal(), { page } = run;
    const addresses = ['overview', 'shipments', 'load/L53', 'load/LCN1', 'address', 'requests', 'finance', 'messages', 'notifications', 'settings'];
    for (const address of addresses) {
      await go(page, address, address.split('/')[0]);
      const text = await words(page.locator('#appView'));
      assert.doesNotMatch(text, /کارگۆ|تڕێلە|گومرگ|سنوور|سنور/, address);
      assert.doesNotMatch(text, /[\u{1F300}-\u{1FAFF}\u{2700}-\u{27BF}]/u, address + ' has a picture letter');
    }
    await done(run);
    console.log('✓ no page speaks of cargo, trailers, borders or customs, and no picture letters');
  }

  // --- A blocked account ----------------------------------------------------------------------------------------
  {
    const run = await portal({ hash: '#load/L53' }), { page } = run;
    await page.locator('#loadBody [data-cargo-line]').first().waitFor();
    await page.route('**/functions/v1/customer-self*', route => route.fulfill({ status: 403, json: { ok: false, error: 'blocked', code: 'account_blocked' } }));
    await page.locator('[data-reload]').first().evaluate(button => button.click());
    await page.locator('#accountAlert:visible').waitFor();
    await page.waitForFunction(() => !document.querySelector('#loadBody [data-cargo-line]'));
    for (const hash of ['overview', 'shipments', 'load/L53', 'finance']) {
      await go(page, hash, hash.split('/')[0]);
      assert.doesNotMatch(await words(page.locator('#main')), /SHEIN|IHERB|2,790|\$21/, hash);
    }
    await go(page, 'overview');
    assert.equal(await words(page.locator('#kpiDue')), '—');
    assert.equal(await page.locator('#homeLoads .load-card').count(), 0);
    await done(run);
    console.log('✓ a blocked account keeps no goods, amounts or counts on any page');
  }
} finally {
  for (const { context } of pages) await context.close().catch(() => {});
  await browser.close();
}
