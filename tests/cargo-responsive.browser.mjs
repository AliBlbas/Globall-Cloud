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
    for (const key of ['[data-op=pending]','[data-biz=warehouse]','[data-tool=inventory]','[data-tool=scan-test]','[data-new-load]']) {
      assert.ok(await page.locator('#view '+key).isVisible(),key+' at '+width);
    }
    if (width<=900) {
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
    assert.equal(await reports.locator('button:visible').count(),5);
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
  await page.locator('[data-filter=ready]').click();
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
  let extraLoads = [{ load_code: '0', status: 'arrived', id: '7a1f0000-0000-4000-8000-000000000099' }], answer = null;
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
    const [status, json, then] = answer;
    then?.();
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
  // Opened by somebody else a moment ago: the server refuses it, the form reads the list again and offers the load.
  await number.fill('77');
  answer = [409, { error: 'Already exists', code: 'duplicate' }, () => { extraLoads = [{ load_code: '77', status: 'receiving', id: L54 }]; }];
  await save.click();
  await offer.waitFor();
  assert.deepEqual([await coloured(), await tidy(note), posted.length], [['کردنەوەی بار 77'], 'ئەم ژمارەی بارە پێشتر هەیە. وەرگرتن لە دوبەی', 1]);
  // A number of a load that the list does not show stays marked until it is changed.
  await number.fill('1');
  answer = [409, { error: 'Already exists', code: 'duplicate' }];
  await save.click();
  await p.waitForFunction(() => document.querySelector('[data-used]').textContent.trim());
  await p.waitForFunction(() => !document.querySelector('#glModal [data-save]').disabled);
  assert.deepEqual([await coloured(), await tidy(note)], [['کردنەوە'], 'ئەم ژمارەی بارە پێشتر هەیە.']);
  assert.deepEqual(await number.evaluate(el => [el === document.activeElement, el.selectionStart, el.selectionEnd]), [true, 0, 1], 'Ready for another number');
  await number.fill('\u0661/a');
  assert.equal(await tidy(note), '');
  answer = [400, { error: 'Load number may use letters, digits, space ( ) / + -' }];
  await save.click();
  await p.waitForFunction(() => document.querySelector('[data-used]').textContent.includes('پیتی ئینگلیزی'));
  assert.equal(posted.at(-1), '1/a', 'Kurdish digits are the same number');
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
  answer = [200, { ok: true, load: { id: L54, load_code: '78' } }, () => p.route('**/functions/v1/cargo-loads?view=load&**', route => route.fulfill({ status: 500, json: { error: 'Internal server error' }, headers: { 'access-control-allow-origin': '*' } }))];
  await save.click();
  await p.locator('.toast.bad').waitFor();
  assert.equal(await form.count(), 0);
  assert.deepEqual(fresh.errors, []);
  console.log('Cargo layout, dispatch times, filters, role boundaries, slow navigation, the page of one load, a used load number and warehouses passed.');
} finally {
  await browser.close();
}
