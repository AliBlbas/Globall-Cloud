// Run against the production bundle. Only GETs for same-site assets leave the
// browser. Accounts, tracking data, messages and all backend calls are fixtures.
import assert from 'node:assert/strict';
import { customerPayload, installMocks, seedSession, sessionFor } from './harness/mock-supabase.mjs';
import { launchStaffBrowser, onlySiteGet, staffPage } from './harness/staff-page.mjs';
import { LANGS, PAGES, pageUrl } from '../scripts/public-pages/render.mjs';

const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const browser = await launchStaffBrowser();
const direction = { ckb: 'rtl', ar: 'rtl', en: 'ltr' };
const picker = page => page.locator('[data-site-lang]:visible');
const choice = 'gc-site-language';
// A load, a shipment entered by staff and a warehouse receipt each have a page of their own.
const portalTabs = ['overview', 'shipments', 'load/L53', 'load/LCN1', `shipment/${customerPayload().shipments[0].id}`, 'receipt/r1',
  'requests', 'finance', 'messages', 'notifications', 'settings'];
const staffTabs = ('overview shipments loads manifest loads-dubai loads-china loads-usa loads-erbil ' +
  'wh-dubai wh-china wh-usa wh-erbil alerts customers pricing warehouses finance analytics ' +
  'excel-review staff-chat customer-chat requests activity settings').split(' ');

async function isolated(role = 'anon', overrides = {}, fixture) {
  const context = await browser.newContext({
    baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    serviceWorkers: 'block', reducedMotion: 'reduce', timezoneId: 'Asia/Baghdad',
  });
  await context.route('**/*', onlySiteGet(baseURL));
  await context.routeWebSocket('**/*', () => {});
  await seedSession(context, role, fixture);
  const errors = [];
  const tab = async () => {
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    await installMocks(page, { role, overrides });
    await page.route('**/api/ready*', route => route.fulfill({ json: { ok: true, status: 'ready' } }));
    return page;
  };
  return { context, page: await tab(), tab, errors };
}

async function expectLanguage(page, code) {
  await page.waitForFunction(value => document.documentElement.lang === value &&
    window.GCLocale?.lang === value, code);
  const state = await page.evaluate(() => [
    document.documentElement.dir,
    ...[...document.querySelectorAll('[data-site-lang], #profLang, #profileForm select[name="locale"]')]
      .filter(node => node.value !== document.documentElement.lang).map(node => node.value),
  ]);
  assert.deepEqual(state, [direction[code]]);
  assert.equal(await picker(page).inputValue(), code);
}

async function choose(page, lang) {
  const select = picker(page);
  await select.scrollIntoViewIfNeeded();
  const accessible = await select.evaluate(node => {
    const r = node.getBoundingClientRect();
    return !!node.getAttribute('aria-label') && r.width >= 44 && r.height >= 44 &&
      document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === node;
  });
  assert.ok(accessible, `Language picker covered or too small at ${page.viewportSize().width}px`);
  await select.selectOption(lang);
  await expectLanguage(page, lang);
}

async function checkView(page, role, name, code) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const result = await page.evaluate(({ role, code }) => {
    const wrong = code === 'en' ? /[ء-ۓ]/ : /[پچڤڕڵۆێەکگژی]/;
    const main = document.querySelector(role === 'customer' ? '.view[data-view]:not([hidden])' : '#view');
    const heading = document.querySelector(role === 'customer' ? '#viewTitle' : '#pageTitle');
    const missing = [];
    // Proper names and personal descriptions from the synthetic fixtures.
    const names = /شیلان ئەحمەد|شئ|ڕێبین عومەر|دلنیا کەریم|ئاراس حەسەن|ئارام کەریم|جلوبەرگ/gu;
    const inspect = value => {
      const s = value?.trim().replace(names, '');
      if (s && wrong.test(s)) missing.push(s.slice(0, 120));
    };
    inspect(document.title);
    for (const node of document.querySelectorAll('body *')) {
      if (node.closest('script, style, [hidden], [data-language-slot], #profLang, #profileForm select[name=locale], textarea')) continue;
      if (!node.getClientRects().length || getComputedStyle(node).visibility === 'hidden') continue;
      for (const child of node.childNodes) if (child.nodeType === 3 && !(node.matches('.ws-welcome h1 bdi') && child.nodeValue === 'ئارام')) inspect(child.nodeValue);
      for (const key of ['placeholder', 'aria-label', 'title', 'alt', 'data-label', 'data-heading']) inspect(node.getAttribute(key));
      if (node.options) for (const option of node.options) inspect(option.textContent);
    }
    return { missing: [...new Set(missing)], heading: heading.textContent.trim(), dir: getComputedStyle(main).direction,
      overflow: document.documentElement.scrollWidth - innerWidth };
  }, { role, code });
  assert.deepEqual(result.missing, [], role + '/' + name + ' · ' + code);
  assert.equal(result.dir, direction[code], name);
  assert.ok(result.heading && (code === 'en' ? /[a-z]/i : /[ء-ي]/).test(result.heading), name + ' · ' + result.heading);
  assert.ok(result.overflow <= 1, name + ' overflow ' + result.overflow);
}

async function servicePages() {
  const { page, context, errors } = await isolated();
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of LANGS.flatMap(lang => PAGES.map(name => pageUrl(lang, name)))) {
    await page.goto(path);
    const result = await page.evaluate(() => {
      const small = [...document.querySelectorAll('a')].filter(node => node.checkVisibility() && node.getBoundingClientRect().height < 43.5).map(node => node.textContent.trim());
      const overflow = document.documentElement.scrollWidth - innerWidth;
      // The names of the other languages and an address abroad stand marked with their own language.
      const { lang } = document.documentElement;
      document.querySelectorAll(`body [lang]:not([lang="${lang}"])`).forEach(node => node.remove());
      const words = document.body.innerText.replace(/Globall Cloud|WhatsApp|SHEIN|iHerb|PlayStation|QiCard|FIB|MSDS|CBM|GC(?:-2026-ab12cd34)?/g, '').replaceAll('گەشە', '');
      const other = { ckb: /[a-z]+/gi, ar: /[a-z]+|\p{Script=Arabic}*[پچڤڕڵۆێەکگژی]\p{Script=Arabic}*/giu, en: /\p{Script=Arabic}+/gu }[lang];
      return { small, other: words.match(other) || [], overflow };
    });
    assert.deepEqual(result, { small: [], other: [], overflow: 0 }, path);
  }
  assert.deepEqual(errors, []);
  await context.close();
}

async function publicPages() {
  const { page, tab, context, errors } = await isolated();
  await page.goto('/');
  await picker(page).waitFor();
  await expectLanguage(page, 'ckb');
  // Each visitor sees the links to the public pages in the language of the page, and the days and addresses read in it.
  const seesPages = async lang => {
    const links = page.locator('.public-links a:visible');
    assert.deepEqual((await links.evaluateAll(all => all.map(link => link.getAttribute('href')))).sort(), PAGES.map(name => pageUrl(lang, name)).sort(), lang);
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      for (const link of await links.all()) {
        const box = await link.boundingBox();
        assert.ok(box?.height >= 44 && box.x >= 0 && box.x + box.width <= width, width + ' · ' + await link.textContent() + ' ' + JSON.stringify(box));
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 1, 'home page overflow at ' + width);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const about = page.locator('#about');
    await about.locator('summary').click();
    for (const part of await about.locator('dd, a, strong').all()) assert.ok(await part.isVisible(), lang + ' · ' + await part.textContent());
    const text = await about.evaluate(node => { const copy = node.cloneNode(true); copy.querySelectorAll('[translate=no]').forEach(part => part.remove()); return copy.textContent.replaceAll('گەشە', ''); });
    if (lang === 'ar') assert.doesNotMatch(text, /[پچڤڕڵۆێەکگژی]/);
    if (lang === 'en') assert.doesNotMatch(text, /[ء-ۓ]/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 1, 'open details overflow in ' + lang);
    await about.locator('summary').click();
  };
  await seesPages('ckb');
  await page.fill('#loginId', 'GC-120');
  await choose(page, 'ar');
  await seesPages('ar');
  assert.equal(await page.textContent('#authTitle'), 'أهلاً بك');
  assert.equal(await page.inputValue('#loginId'), 'GC-120');
  await page.click('#tabTrack');
  await page.fill('#trackId', 'GC-2026-4F7A21C9');
  await choose(page, 'en');
  assert.equal(await page.inputValue('#trackId'), 'GC-2026-4F7A21C9');
  await seesPages('en');
  assert.equal(await page.textContent('#authTitle'), 'Track shipment');
  assert.equal(await page.title(), 'Track shipment — Globall Cloud');
  await page.click('#trackSubmit');
  await page.locator('#trackResult').getByText('GC-2026-4F7A21C9').first().waitFor();
  assert.doesNotMatch(await page.innerText('#trackResult'), /[ء-ۓ]/);
  await choose(page, 'ar');
  assert.doesNotMatch(await page.innerText('#trackResult'), /[پچڤڕڵۆێەکگژی]/);
  const second = await tab();
  await second.goto('/staff');
  await expectLanguage(second, 'ar');
  assert.match(await second.title(), /تسجيل الدخول/);
  await choose(second, 'en');
  await expectLanguage(page, 'en');
  await second.goto('/missing-language-test');
  await expectLanguage(second, 'en');
  assert.match(await second.title(), /Page not found/);
  await choose(second, 'ckb');
  await expectLanguage(page, 'ckb');
  await page.reload();
  await expectLanguage(page, 'ckb');
  assert.equal(await page.evaluate(key => localStorage.getItem(key), choice), 'ckb');
  assert.deepEqual(errors, []);
  await context.close();

  // Only deny the language key. An independent auth library also uses storage.
  const denied = await isolated();
  await denied.page.addInitScript(key => {
    for (const name of ['getItem', 'setItem']) {
      const original = Storage.prototype[name];
      Storage.prototype[name] = function (which, ...args) {
        if (which === key) throw new DOMException('Storage unavailable', 'SecurityError');
        return original.call(this, which, ...args);
      };
    }
  }, choice);
  await denied.page.goto('/');
  await choose(denied.page, 'en');
  assert.equal(await denied.page.textContent('#authTitle'), 'Welcome');
  assert.deepEqual(denied.errors, []);
  await denied.context.close();
}

async function recoverLanguage() {
  // A transient failure should retry only the missing scripts and styles.
  // Keep the retry pending until after the customer has started typing.
  const { page, context, errors } = await isolated();
  const attempts = new Map();
  let resume;
  const waiting = new Promise(resolve => { resume = resolve; });
  const assets = ['/app/site-locale.js', '/app/messages-portal.js', '/app/languages.css',
    '/app/portal.css', '/app/portal-polish-20261216.css'];
  await page.route(url => url.origin === baseURL && assets.includes(url.pathname), async route => {
    const url = new URL(route.request().url());
    const list = attempts.get(url.pathname) || [];
    attempts.set(url.pathname, [...list, url.searchParams]);
    if (!list.length) return route.fulfill({ status: 503, contentType: 'text/plain', body: 'Unavailable' });
    await waiting;
    return route.fallback();
  });
  await page.addInitScript(key => localStorage.setItem(key, 'ar'), choice);
  try {
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.fill('#loginId', 'GC-1054');
  } finally {
    resume();
  }
  await page.waitForLoadState('load');
  await page.waitForFunction(() => window.GCLocale?.hasMessages && document.querySelector('#authTitle')?.textContent === 'أهلاً بك' &&
    getComputedStyle(document.querySelector('#authView [data-site-lang]')).position === 'absolute');
  await page.waitForFunction(paths => paths.every(path =>
    [...document.styleSheets].some(sheet => sheet.href && new URL(sheet.href).pathname === path && sheet.cssRules.length)),
    assets.filter(path => path.endsWith('.css')));
  await expectLanguage(page, 'ar');
  await choose(page, 'en');
  assert.equal(await page.inputValue('#loginId'), 'GC-1054');
  assert.equal(await page.textContent('#authTitle'), 'Welcome');
  for (const path of assets) {
    const requests = attempts.get(path);
    assert.equal(requests?.length, 2, 'One retry for ' + path);
    assert.equal(requests[0].get('v'), requests[1].get('v'));
    assert.equal(requests[1].get('gc_asset_retry'), '1');
  }
  assert.deepEqual(errors, []);
  await context.close();
}

async function secondFactor() {
  // A verified factor on the synthetic user makes the SDK show the challenge.
  // The language preference can be changed without submitting a code.
  const fixture = sessionFor('staff');
  fixture.user.factors = [{ id: 'factor-1', factor_type: 'totp', status: 'verified' }];
  let profileReads = 0;
  const { page, context, errors } = await isolated('staff', {
    '/auth/v1/user': fixture.user,
    'fn:staff-ops-hub/': () => { profileReads++; return { profile: {} }; },
  }, fixture);
  await page.goto('/staff');
  await page.waitForSelector('#mfaCode');
  await page.fill('#mfaCode', '135');
  for (const [code, label] of [['ar', 'رمز التحقق بخطوتين'], ['en', '2FA code'], ['ckb', 'کۆدی 2FA']]) {
    await choose(page, code);
    assert.equal(await page.textContent('label[for="mfaCode"]'), label);
    assert.equal(await page.inputValue('#mfaCode'), '135');
    assert.equal(await page.locator('.gc-shell').count(), 0);
  }
  assert.equal(profileReads, 0);
  assert.deepEqual(errors, []);
  await context.close();
}

// Every notice the server writes in Kurdish, in the exact shape it is stored, isolates included.
// A new or changed notice needs a row in app/messages-portal.js, or it stays Kurdish for Arabic and English customers.
const i = value => `\u2066${value}\u2069`;
const serverNotices = [
  // cargo-loads
  ['کاڵاکانت لە دوبەی وەرگیران', `بار ${i('DXB-66')} · 🚛 وشکانی · ${i('SHEIN')} · 2 کارتۆن · 12 دانە · 3 وێنە · ${i('JT5894')}`],
  ['کاڵاکانت لە چین وەرگیران', `بار ${i('CN-SEA-1')} · 🚢 دەریایی · ${i('GENERAL')} · 2 کارتۆن · 0 دانە`],
  ['کاڵاکانت لە ئەمریکا وەرگیران', `بار ${i('US-AIR-2')} · ✈️ ئاسمانی · ${i('GENERAL')} · 1 کارتۆن · 4 دانە`],
  ['5 پارسێلت لە دوبەی وەرگیران', `بار ${i('DXB-66')} · 🚛 وشکانی · ${i('SHEIN')} · 5 پارسێل · کۆی ئەم بارە: 7 کارتۆن · 12 دانە`],
  ['7 پارسێلت لە دوبەی وەرگیران', `بار ${i('DXB-66')} · 🚛 وشکانی · ${i('SHEIN')} · 7 پارسێل · کۆی ئەم جۆرە لەم بارەدا · 7 دانە`],
  ['7 پارسێلت لە دوبەی وەرگیران', `بار ${i('DXB-66')} · 🚛 وشکانی · ${i('SHEIN')} · 7 پارسێل · کۆی ئەم جۆرە لەم بارەدا · 1 کارتۆن · 7 دانە`],
  ['وردەکاریی کاڵاکەت لە کۆگای هەولێر نوێ کرایەوە', `بار ${i('DXB-66')} · ${i('SHEIN')} · 12 پارسێل · 2 کارتۆن · ${i('14.2 kg')} · ${i('60$ (100,800 IQD)')}`],
  ['کارتۆنەکەت گەیشتە هەولێر', `بار ${i('DXB-66')} · 1 کارتۆن · ${i(12)} پارسێل`],
  ['کارتۆنەکانت گەیشتنە هەولێر', `بار ${i('DXB-66')} · ${i('SHEIN')} · ${i('3/3')} کارتۆن`],
  ['کاڵاکانت گەیەندران', `${i('SHEIN')} · 12 پارسێل · 2 کارتۆن`],
  ['کاڵاکانت گەیەندران', `بار ${i('DXB-66')} · ${i('SHEIN')} · 2 کارتۆن · وەرگر: Test Receiver`],
  ['پارەکەت وەرگیرا', `${i('137.25 USD')} · ${i('2026-12-16')}`],
  // account-admin, customer-self, warehouse-receiving, warehouse-notify
  ['کاڵاکەت لە کۆگای دوبەی وەرگیرا', 'وردەکاری، وێنە و ژمارەی کارتۆن لە بەشی بارەکان ببینە.'],
  ['کاڵاکەت لە کۆگا وەرگیرا', 'وردەکاری و بەڵگەی کاڵاکەت لە بەشی بارەکان ببینە.'],
  // customer-requests
  ['داواکارییەکەت قبوڵکرا', 'ستافی Globall Cloud داواکارییەکەتی قبوڵکرد؛ بەم زووانە پەیوەندیت پێوە دەکەین.'],
  ['داواکارییەکەت ڕەتکرایەوە', 'هۆکار: Test reason'],
  ['نرخی داواکارییەکەت ئامادەیە', 'نرخ: 940 USD. لە بەشی داواکاری و نرخ پەسەندی بکە.'],
  // staff-ops-hub
  ['قەرزی نوێ تۆمار کرا', 'بڕێکی نوێ لەسەر هەژماری کڕیاری تۆ تۆمار کرا. · 137.25 USD'],
  ['پارەدان تۆمار کرا', 'پارەدانێک لە هەژماری کڕیاری تۆ تۆمار کرا. · 137.25 USD'],
  ['گەڕاندنەوەی پارە تۆمار کرا', 'گەڕاندنەوەیەک لە هەژماری کڕیاری تۆ تۆمار کرا. · 137.25 USD'],
  ['باڵانسی هەژمار نوێکرایەوە', 'ڕێکخستنێک لە باڵانسی هەژماری تۆ تۆمار کرا. · 137.25 USD'],
  // staff-shipment-control and staff-shipment-v5
  ['بارەکەت نوێکرایەوە', 'دۆخی بارەکەت لە Globall Cloud نوێکرایەوە.'],
  ['دۆخی بارەکەت نوێکرایەوە', 'دۆخی گشتی باری GC-2026-TEST نوێکرایەوە بۆ delivered · شوێن: Erbil.'],
  ['Status گۆڕدرا بۆ delivered', 'Status لەلایەن Test Staff نوێکرایەوە.'],
  ['ناوەڕۆکی بار نوێکرایەوە', 'وردەکاریی ناوەڕۆکی بار لەلایەن Test Staff نوێکرایەوە.'],
  ['نوێکردنەوەی عملیات', 'دۆخی بار لەلایەن Test Staff نوێکرایەوە.'],
  ['ناوەڕۆکی باری کڕیار نوێکرایەوە', 'وردەکاریی کاڵاکانی باری GC-2026-TEST نوێکرانەوە.'],
  ['نوێکردنەوەی بار', 'نوێکردنەوەیەکی گشتی بۆ باری GC-2026-TEST هەیە.'],
  // Database functions
  ['ئەکاونتی Globall Cloud ـت دروستکرا', 'کۆدی ناسینەوەی تۆ GC-5894 ـە. لە ئێستاوە دەتوانیت Tracking و زانیارییەکانی بارەکانت لە Customer Portal ببینیت.'],
  ['بارەکەت لە ڕێگادایە', 'دۆخی بار نوێکرایەوە.'],
  ['بارەکەت وەرگیرا', 'دۆخی بار نوێکرایەوە.'],
  ['بار لە دوبەی نێردرا', 'مانيفێستی LM-12 لە دوبەی بۆ هەولێر نێردرا.'],
  ['بار گەیشتە هەولێر', 'مانيفێستی LM-12 گەیشتە کۆگای هەولێر.'],
  ['ناردنی مانيفێست هەڵوەشێنرایەوە', 'مانيفێستی LM-12 هەڵوەشێنرایەوە.'],
];

async function customer() {
  const payload = customerPayload();
  payload.notifications.push(...serverNotices.map(([title, body], n) => ({ id: `s${n}`, title, body, created_at: payload.notifications[0].created_at })));
  payload.profile.preferred_language = 'ar';
  payload.notifications.unshift(
    { id: 'n4', title: 'GC-5894', body: '<img src=x onerror=alert(1)> INV-2026-0157' },
    { id: 'n5', title: 'تم تسجيل دفعة', body: 'تم تسجيل دفعة على حسابك. · 137.25 USD' },
    { id: 'n6', title: 'Shipment registered', body: 'Shipment GC-2026-TEST was registered and is now available in your customer console.' },
    { id: 'n7', title: 'کاڵاکەت لە کۆگای دوبەی وەرگیرا', body: 'کۆگا: دوبەی\\nکارتۆن: 5\\nبەروار و کات (هەولێر): 4 ئایار 2026 · 15:31' },
  );
  const posts = [];
  const { context, page, errors } = await isolated('customer', { 'fn:customer-self': (url, req) => {
    if (req.method() === 'POST') posts.push(req.postDataJSON().action);
    return payload;
  } });
  // A saved profile language wins over the old per-finance setting.
  await page.addInitScript(id => localStorage.setItem('gc-portal-finance-language:'+id,'en'),sessionFor('customer').user.id);
  await page.goto('/#overview');
  await page.waitForSelector('#homeLoads .load-card');
  await expectLanguage(page, 'ar');
  const open = async name => {
    await page.evaluate(tab => { location.hash = tab; }, name);
    await page.locator('.view[data-view="' + (name.includes('/') ? 'load' : name) + '"]:visible').waitFor();
    if (name.includes('/')) await page.locator('#loadBody .load-card').first().waitFor();
  };
  for (const name of portalTabs) {
    await open(name);
    if (name === 'requests') {
      await page.fill('#reqDescription', 'Dashboard · بارەکان · 1124');
      await page.selectOption('#reqCountry', 'dubai');
    }
    // The rows of the settings are read while they stand open. The address book asks the server first and has its own suite.
    if (name === 'settings') for (const row of await page.locator('.settings > details:not(#deliverySettings) > summary').all()) if (await row.isVisible()) await row.click();
    for (const code of ['en', 'ar']) {
      await choose(page, code);
      await checkView(page, 'customer', name, code);
      if (name === 'requests') {
        assert.equal(await page.inputValue('#reqDescription'), 'Dashboard · بارەکان · 1124');
        assert.equal(await page.inputValue('#reqCountry'), 'dubai');
      }
      if (name === 'notifications') {
        const copy = await page.innerText('#notificationList');
        assert.match(copy, /137\.25 USD/);
        assert.match(copy, /GC-2026-TEST/);
        if (code === 'en') assert.ok(copy.includes('Air') && !/(?<![\d/.,])1 cartons/.test(copy), 'one carton reads "1 carton"');
        const codes = await page.locator('#notificationList bdi.ltr').allTextContents();
        for (const id of ['GC-5894', 'INV-2026-0157', 'GC-2026-TEST']) assert.ok(codes.includes(id), id);
        assert.equal(await page.locator('#notificationList img[src="x"]').count(), 0);
        assert.ok(copy.includes('<img src=x onerror=alert(1)>'));
        assert.match(copy, code === 'ar' ? /تم تسجيل دفعة/ : /Customer payment recorded/);
        assert.match(copy, code === 'ar' ? /4 أيار 2026/ : /4 May 2026/);
      }
    }
  }
  await page.fill('#profName', 'New name');
  await page.selectOption('#profLang', 'en');
  await expectLanguage(page, 'en');
  assert.equal(await page.inputValue('#profName'), 'New name');
  await open('finance');
  assert.equal(await page.locator('[data-view=finance]').getAttribute('lang'),'en','Finance uses customer settings');
  assert.equal(await page.locator('[data-view=finance] :is([data-fin-lang],[data-site-lang],#finLanguages)').count(),0);
  await choose(page,'ckb');
  await expectLanguage(page, 'ckb');
  await open('notifications');
  assert.match(await page.innerText('#notificationList'), /پارەدان تۆمار کرا/);
  await choose(page, 'en');
  await page.setViewportSize({ width: 320, height: 720 });
  await open('overview');
  await checkView(page, 'customer', 'overview-320', 'en');
  assert.ok(await page.locator('.view[data-view="overview"] :is(.id-card, .load-card, .money-card)').evaluateAll(nodes =>
    nodes.length >= 3 && nodes.every(el => el.clientWidth + 1 >= el.scrollWidth)));
  await page.reload();
  await page.waitForSelector('#homeLoads .load-card');
  await expectLanguage(page, 'en');
  assert.equal(await page.textContent('#viewTitle'), 'Home');
  assert.equal(await page.textContent('#greetName'), payload.profile.name);
  assert.deepEqual(posts, []);
  assert.deepEqual(errors, []);
  await context.close();
}

// On a slow connection the dashboard waits for the server for seconds, and a reply can fail.
async function staffWaiting() {
  const held = [];
  const { page, context, errors } = await staffPage(browser, { tab: 'overview', width: 390, beforeNavigate: page =>
    page.route(url => url.pathname.startsWith('/functions/v1/') && /^(shipments|alerts|customers|finance|quote_requests|task|log|outbox)$/.test(url.searchParams.get('kind')), route =>
      route.request().method() === 'GET' ? new Promise(done => held.push(() => done(route.fulfill({
        status: 503, json: { error: 'Synthetic reply unavailable' }, headers: { 'access-control-allow-origin': '*' } })))) : route.fallback()) });
  await page.locator('[data-ws-space=follow]').click();
  await page.locator('.gc-customer-bridge-panel .pill.cyan').waitFor();
  for (const code of ['ar', 'en']) {
    await choose(page, code);
    await checkView(page, 'staff', 'overview-waiting', code);
  }
  assert.ok(held.length > 5, 'the dashboard still waits for the server');
  held.forEach(reply => reply());
  await page.locator('.gc-dashboard-health').waitFor();
  for (const code of ['ar', 'en']) {
    await choose(page, code);
    await checkView(page, 'staff', 'overview-failed', code);
  }
  assert.deepEqual(errors, []);
  await context.close();
}

async function staff() {
  const { page, context, errors } = await staffPage(browser, { tab: 'overview', width: 390 });
  const open = async tab => {
    await page.evaluate(name => window.gcStaffLoadTab(name), tab);
    await page.waitForFunction(name => document.getElementById('view')?.dataset.gcView === name, tab === 'loads' ? 'loads-dubai' : tab);
  };
  for (const name of staffTabs) {
    await open(name);
    if (name === 'settings') await page.fill('#profileForm [name=full_name]', 'Name in progress');
    for (const code of ['ar', 'en']) {
      await choose(page, code);
      await checkView(page, 'staff', name, code);
      if (name === 'overview') {
        const dateDirection = await page.locator('.tower-meta-date bdi').evaluate(node => getComputedStyle(node).direction);
        assert.equal(dateDirection, direction[code], 'Dashboard date order');
      }
      if (name === 'settings') assert.equal(await page.inputValue('#profileForm [name=full_name]'), 'Name in progress');
    }
  }
  await page.selectOption('#profileForm select[name=locale]', 'ar');
  await expectLanguage(page, 'ar');
  assert.equal(await page.textContent('#pageTitle'), 'الإعدادات');
  await page.click('#gcStaffMobileMenuButton');
  await page.locator('#gcStaffMobileDrawer [data-mobile-tab=finance]').click();
  await page.locator('#financeTop').waitFor();
  assert.equal(await page.locator('#view').getAttribute('lang'),'ar','Finance uses staff settings');
  assert.equal(await page.locator('#view :is([data-fin-lang],[data-site-lang],.gc-fin-languages)').count(),0);
  await choose(page,'en');
  await expectLanguage(page, 'en');
  await page.click('#gcStaffMobileMenuButton');
  const drawerCopy = await page.innerText('#gcStaffMobileDrawer');
  assert.match(drawerCopy, /Dashboard/);
  assert.doesNotMatch(drawerCopy.replace('ئارام کەریم', ''), /[ء-ۓ]/);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 1440, height: 950 });
  await open('settings');
  await checkView(page, 'staff', 'settings-wide', 'en');
  await choose(page, 'ckb');
  assert.equal(await page.textContent('#pageTitle'), 'ڕێکخستنەکان');
  await choose(page, 'ar');
  await page.reload();
  await page.waitForFunction(() => window.__gcStaffEnhancementsLoaded === true);
  await expectLanguage(page, 'ar');
  await open('overview');
  await checkView(page, 'staff', 'overview-wide', 'ar');
  assert.deepEqual(errors, []);
  await context.close();
}

async function recordsAndPrint() {
  // These names, messages and product types intentionally match UI labels.
  const stamp = '2026-12-03T18:24:00Z';
  const receipt = {
    id: 'receipt-1', customer_name: 'بار', directory_customer_name: 'بار',
    location: 'Dubai', source_warehouse: 'Dubai', origin: 'Dubai', destination: 'Erbil',
    gc_code_detected: 'GC-1054', customer_phone: '+9647500000000', batch_code: 'B-123',
    barcode: 'QA-5678', received_at: stamp, carton_count: 2, weight_actual: 7,
    created_by_name: 'سارا', product_type: 'کڕیار',
  };
  const overrides = {
    'fn:staff-ops-hub/': { profile: { settings: { locale: 'ar' } } },
    'fn:warehouse-receiving/': { items: [
      receipt, { ...receipt, id: 'receipt-2', batch_code: 'B-OTHER', gc_code_detected: 'GC-1088' },
    ] },
    'fn:account-admin/': { rooms: [{ id: 'one', name: 'بار', description: 'ڕێکخستنەکان',
      messages: [{ sender_id: 'them', sender: { full_name: 'نرخ' }, body: 'کڕیار', created_at: stamp }] }] },
    'fn:operations-v4/': {
      threads: [{ id: 'thr', gc_code: 'GC-1040', subject: 'کۆگا', status: 'open', customer_user_id: 'x' }],
      messages: [{ sender_type: 'customer', thread_id: 'thr', body: 'نرخ', created_at: stamp }],
    },
  };
  const { page, context, errors, seen } = await staffPage(browser, {
    tab:'wh-dubai', overrides,
    beforeNavigate:p=>p.addInitScript(id=>localStorage.setItem('gc-staff-finance-language:'+id,'en'),sessionFor('staff').user.id),
  });
  await expectLanguage(page, 'ar');
  for (const [tab, sample] of [['staff-chat', ['بار', 'ڕێکخستنەکان', 'نرخ', 'کڕیار']], ['customer-chat', ['کۆگا', 'نرخ']]]) {
    await page.evaluate(name => window.gcStaffLoadTab(name), tab);
    for (const code of ['en', 'ar']) {
      await choose(page, code);
      const view = await page.innerText('#view');
      for (const value of sample) assert.ok(view.includes(value), tab + ' lost ' + value);
      assert.match(view, code === 'en' ? /3 December 2026/ : /3 كانون الأول 2026/);
    }
  }
  await page.evaluate(() => window.gcStaffLoadTab('wh-dubai'));
  await page.click('[data-wv=receipts]');
  await page.waitForSelector('#warehouseCards');
  const button = page.locator('#gcReceiptLabelStudioBtn');
  const reads = () => seen.filter(path => path.startsWith('GET ') && path.includes('warehouse-receiving')).length;
  const initial = reads();
  assert.ok(initial > 0);
  assert.match(await page.innerText('#warehouseCards'), /B-OTHER/);
  await page.fill('#warehouseSearch', 'no matching rows');
  assert.ok(await button.isDisabled());
  await page.fill('#warehouseSearch', 'B-123');
  for (const code of ['en', 'ar']) {
    await choose(page, code);
    assert.equal(await page.inputValue('#warehouseSearch'), 'B-123');
    await button.click();
    assert.equal(await page.innerText('#gcRlTitle'), code === 'en' ? 'Receipts and stickers' : 'الإيصالات والملصقات');
    assert.equal(await page.locator('#gcRlRecords [data-gc-rl-record]').count(), 1);
    if (code === 'ar') await page.selectOption('#gcRlReceiptPaper', 'thermal');
    const [popup] = await Promise.all([
      page.waitForEvent('popup'),
      page.click(code === 'en' ? '#gcRlPrintBoth' : '#gcRlPrintReceipt'),
    ]);
    await popup.waitForSelector(code === 'en' ? '.receipt-a4' : '.receipt-thermal');
    const result = await popup.evaluate(() => {
      window.print = () => {};
      const root = document.documentElement;
      return { lang: root.lang, dir: root.dir, labels: document.querySelectorAll('.shipping-label').length,
        copy: document.body.innerText };
    });
    await popup.close();
    assert.equal(result.lang, code);
    assert.equal(result.dir, direction[code]);
    assert.equal(result.labels, code === 'en' ? 2 : 0);
    for (const value of ['بار', 'کڕیار', 'GC-1054', 'QA-5678', 'B-123']) assert.ok(result.copy.includes(value), value);
    assert.doesNotMatch(result.copy, /B-OTHER|GC-1088|کانوونی/);
    assert.match(result.copy, code === 'en' ? /3 December 2026/ : /3 كانون الأول 2026/);
    await page.keyboard.press('Escape');
    await page.locator('#gcReceiptLabelStudio').waitFor({ state: 'detached' });
    assert.ok(await button.evaluate(node => node === document.activeElement));
  }
  assert.equal(reads(), initial);
  await choose(page, 'en');
  await page.evaluate(() => window.gcStaffLoadTab('settings'));
  await expectLanguage(page, 'en');
  assert.deepEqual(errors, []);
  await context.close();
}

try {
  await servicePages();
  await publicPages();
  await recoverLanguage();
  await secondFactor();
  console.log('Public language, tracking, two-factor challenge and cross-tab preference checks passed.');
  await customer();
  console.log('Customer language, form and notification checks passed.');
  await staffWaiting();
  console.log('The staff dashboard is translated while it waits and when a reply fails.');
  await staff();
  await recordsAndPrint();
  console.log('Saved profile, original messages, filtered receipts, bilingual A4 and thermal print checks passed.');
  console.log('Site language passed on public pages, 10 customer views and 24 staff tabs, including cross-tab updates, drafts, notices, navigation and storage failures.');
} finally {
  await browser.close();
}
