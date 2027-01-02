// The settings on one screen, and the offer of phone alerts on the home page.
// The browser, the page files and the clicks are real; the phone and the account behind them are invented.
import assert from 'node:assert/strict';
import { launchStaffBrowser, onlySiteGet, setSiteLanguage } from './harness/staff-page.mjs';
import { customerPayload, installMocks, seedSession, sessionFor } from './harness/mock-supabase.mjs';
import { fakeAlertService, fakePhone, IPHONE } from './harness/phone-alerts.mjs';

const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const browser = await launchStaffBrowser();

async function portal({ data = customerPayload(), phone = {}, server = {}, userAgent, touch = true, width = 390, height = 844, hash = '#settings', post, login } = {}) {
  const context = await browser.newContext({ baseURL, viewport: { width, height }, hasTouch: touch, isMobile: width <= 600, reducedMotion: 'reduce',
    serviceWorkers: 'block', timezoneId: 'Asia/Baghdad', ...(userAgent ? { userAgent } : {}) });
  await context.route('**/*', onlySiteGet(baseURL));
  await context.routeWebSocket('**/*', () => {});
  const session = sessionFor('customer');
  await seedSession(context, 'customer', login ? { ...session, user: { ...session.user, email: login } } : session);
  const page = await context.newPage(), errors = [], live = { data, posts: [], reads: 0 };
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  await fakePhone(page, phone);
  await installMocks(page, { role: 'customer', overrides: { 'fn:customer-self': (url, request) => {
    if (request.method() !== 'POST') { live.reads += 1; return live.data; }
    const body = request.postDataJSON();
    live.posts.push(body);
    return post?.(body, live) || { ok: true };
  } } });
  const alerts = await fakeAlertService(page, server);
  await page.goto('/' + hash);
  await page.locator('.view:visible').waitFor();
  if (hash === '#settings') await page.locator('#deviceAlerts h3').waitFor();
  return { context, page, live, alerts, errors, offer: page.locator('#alertsOffer'), log: () => page.evaluate(() => window.phoneLog) };
}
const done = async ({ context, errors }) => { assert.deepEqual(errors, []); await context.close(); };
const words = async locator => (await locator.innerText()).replace(/[\u2066-\u2069\u200e\u200f]/g, '').replace(/\s+/g, ' ').trim();
const fits = page => page.evaluate(() => [...document.querySelectorAll('html, .settings, .settings *, .home, .home *')]
  .filter(x => x.clientWidth && x.scrollWidth > x.clientWidth + 2 && getComputedStyle(x).overflowX !== 'hidden').map(x => [x.tagName, x.id, x.className]));
const row = (page, id) => page.locator(`#${id} > summary`);
const go = async (page, hash) => {
  await page.evaluate(value => { location.hash = value; }, hash);
  await page.locator(`.view[data-view="${hash}"]`).waitFor();
};
const prefs = extra => ({ ...customerPayload(), notification_preferences: { in_app_enabled: true, whatsapp_enabled: false, email_enabled: false, sms_enabled: false, quiet_hours_start: null, quiet_hours_end: null, ...extra } });
const saved = live => live.posts.filter(post => post.action === 'update_notification_preferences').map(post => post.data);

try {
  // --- One screen: what helps first, then one row for each thing ----------------------------------------------------
  {
    const run = await portal(), { page, live } = run;
    const parts = await page.locator('.settings > :visible').evaluateAll(all => all.map(node => node.id));
    assert.deepEqual(parts, ['deviceAlerts', 'profileFold', 'deliverySettings', 'passwordFold', 'accountCard']);
    assert.equal(await page.locator('.settings details[open]').count(), 0, 'every row is closed at first');
    const height = await page.locator('.view[data-view="settings"]').evaluate(node => node.offsetHeight);
    assert.ok(height < 780, `the settings are ${height}px long on a phone`);
    assert.equal(await page.locator('.settings input[type=checkbox]').count(), 0, 'no switch for a channel that does not work');
    assert.doesNotMatch(await words(page.locator('.settings')), /SMS|WhatsApp|واتس/);
    assert.match(await words(row(page, 'profileFold')), /شیلان ئەحمەد.*750 000 0000/, 'the row shows what is saved');
    assert.match(await words(page.locator('#accountCard')), /GC-1005/);
    assert.equal(await page.locator('#accountCard [data-logout]').isVisible(), true);

    // My details: saved in place, and the row follows.
    await row(page, 'profileFold').click();
    await page.locator('#profName').fill('شیلان عومەر');
    live.data = { ...live.data, profile: { ...live.data.profile, name: 'شیلان عومەر', phone: '' } };
    await page.locator('#profileForm button[type=submit]').click();
    await page.locator('#profileMsg.is-success').waitFor();
    await page.waitForFunction(() => /عومەر/.test(document.querySelector('#profileFold > summary').innerText));
    assert.match(await words(row(page, 'profileFold')), /ژمارەی مۆبایلت زیاد بکە/, 'a missing number is asked for');
    // A number that is not complete: the form says it in the customer's language, goes to the field and keeps what was typed.
    const details = route => route.request().postDataJSON()?.action !== 'update_profile' ? route.fallback()
      : route.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, json: { error: 'ژمارەی مۆبایلەکە تەواو نییە. بۆ نموونە: 0750 123 4567', code: 'profile_phone' } });
    await page.route('**/functions/v1/customer-self', details);
    await page.locator('#profPhone').fill('0750 12');
    await page.locator('#profileForm button[type=submit]').click();
    for (const [lang, said] of [['ar', 'رقم الموبايل غير مكتمل'], ['en', 'The mobile number is not complete'], ['ckb', 'ژمارەی مۆبایلەکە تەواو نییە']]) {
      await setSiteLanguage(page, lang);
      await page.locator('#profileMsg.is-error').filter({ hasText: said }).waitFor();
    }
    assert.deepEqual(await page.evaluate(() => [document.activeElement.id, document.querySelector('#profPhone').value]), ['profPhone', '0750 12']);
    await page.unroute('**/functions/v1/customer-self', details);
    assert.deepEqual(live.posts.map(post => post.action), ['update_profile']);

    // The password row keeps its own rules.
    await row(page, 'passwordFold').click();
    await page.locator('#pwCurrent').fill('old-password-1');
    await page.locator('#pwNew').fill('hawler7');
    await page.locator('#passwordForm button[type=submit]').click();
    await page.locator('#passwordMsg.is-error').filter({ hasText: /\b8\b/ }).waitFor();
    // The account service needs an English letter and a digit too. The page asks for the missing one before it sends.
    for (const [next, missing] of [['only-english-letters', '(123)'], ['123456789012', '(abc)']]) {
      await page.locator('#pwNew').fill(next);
      await page.locator('#pwConfirm').fill(next);
      await page.locator('#passwordForm button[type=submit]').click();
      await page.locator('#passwordMsg.is-error').filter({ hasText: missing }).waitFor();
    }
    // A password that everybody knows passes those rules and is refused by the account service: the page says why.
    await page.route('**/functions/v1/account-self-password', route => route.request().method() === 'OPTIONS' ? route.fallback()
      : route.fulfill({ status: 400, headers: { 'access-control-allow-origin': '*' }, json: { error: 'This password is well known and easy to guess. Choose another one.', code: 'weak_password', reason: 'known' } }));
    await page.locator('#pwNew').fill('welcome123456');
    await page.locator('#pwConfirm').fill('welcome123456');
    await page.locator('#passwordForm button[type=submit]').click();
    await page.locator('#passwordMsg.is-error').filter({ hasText: 'دوو وشەی جیاواز' }).waitFor();
    assert.deepEqual(await fits(page), []);
    // Eight characters are enough, and they are sent as typed.
    const sent = [];
    await page.unroute('**/functions/v1/account-self-password');
    await page.route('**/functions/v1/account-self-password', route => {
      if (route.request().method() === 'OPTIONS') return route.fallback();
      sent.push(route.request().postDataJSON());
      return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { ok: true, message: 'Password updated successfully.' } });
    });
    await page.locator('#pwNew').fill('hawler27');
    await page.locator('#pwConfirm').fill('hawler27');
    await page.locator('#passwordForm button[type=submit]').click();
    await page.locator('#passwordMsg:not(.is-error)').filter({ hasText: 'وشەی نهێنی' }).waitFor();
    assert.deepEqual(sent, [{ password: 'hawler27' }]);
    await done(run);
    console.log('✓ the alert card, three rows and the account fit one screen; a row shows what is saved and opens in place');
  }

  // --- A password manager keeps a new password under what the customer signs in with, not under a contact address -------
  for (const [login, kept] of [['gc-1005@customers.globall-cloud.internal', 'GC-1005'], ['customer@example.com', 'customer@example.com']]) {
    const data = customerPayload();
    data.profile = { ...data.profile, email: 'office@example.com' };
    const run = await portal({ data, login });
    await run.page.waitForFunction(name => document.querySelector('#pwUser').value === name, kept);
    await done(run);
  }
  console.log('✓ a new password is kept under the GC code or the sign-in address');

  // --- The group and the WhatsApp number only when there are any -------------------------------------------------------
  {
    const data = customerPayload();
    data.profile = { ...data.profile, whatsapp_group_name: 'GCX 12', whatsapp_phone: '+964 750 111 2222' };
    const run = await portal({ data }), account = run.page.locator('#accountCard');
    assert.match(await words(account), /GCX 12.*750 111 2222/);
    await done(run);
  }

  // --- Quiet hours: only with something to keep quiet, and the other channels keep their value ---------------------------
  {
    const run = await portal({ data: prefs({ email_enabled: true, whatsapp_enabled: true }) }), { page, live } = run;
    const quiet = page.locator('#quietHours');
    assert.equal(await quiet.isVisible(), false, 'without alerts there is nothing to keep quiet');
    await page.locator('[data-alerts-on]').tap();
    await quiet.waitFor();
    assert.match(await words(row(page, 'quietHours')), /دیاری نەکراوە/);
    await row(page, 'quietHours').click();
    await page.locator('#prefQuietStart').fill('22:00');
    await page.locator('#prefsForm [type=submit]').click();
    await page.locator('#prefsMsg.is-error').waitFor();
    assert.deepEqual(saved(live), [], 'one time alone is not saved');
    await page.locator('#prefQuietEnd').fill('08:00');
    live.data = prefs({ email_enabled: true, whatsapp_enabled: true, quiet_hours_start: '22:00:00', quiet_hours_end: '08:00:00' });
    await page.locator('#prefsForm [type=submit]').click();
    await page.locator('#prefsMsg.is-success').waitFor();
    assert.deepEqual(saved(live), [{ in_app_enabled: true, whatsapp_enabled: true, email_enabled: true, sms_enabled: false, quiet_hours_start: '22:00', quiet_hours_end: '08:00' }]);
    await page.waitForFunction(() => /22:00 – 08:00/.test(document.querySelector('#quietHours > summary').innerText.replace(/[\u2066-\u2069]/g, '')));
    // Saved hours stay in reach after the alerts are switched off, and can be taken away with one tap.
    await page.locator('[data-alerts-off]').tap();
    await page.locator('[data-alerts-on]').waitFor();
    assert.equal(await quiet.isVisible(), true);
    live.data = prefs({ email_enabled: true, whatsapp_enabled: true });
    await page.locator('#quietClear').click();
    await page.waitForFunction(() => /دیاری نەکراوە/.test(document.querySelector('#quietHours > summary').innerText));
    assert.deepEqual([saved(live).at(-1).quiet_hours_start, saved(live).at(-1).quiet_hours_end], [null, null]);
    assert.equal(await page.locator('#prefQuietStart').inputValue(), '');
    assert.equal(await quiet.isVisible(), true, 'the open row does not vanish under the finger');
    await go(page, 'overview');
    await go(page, 'settings');
    assert.equal(await quiet.isVisible(), false);
    await done(run);
    console.log('✓ quiet hours belong to the alerts; saving them leaves every other channel as it was');
  }

  // --- Notices that were switched off earlier can be switched on again ------------------------------------------------------
  {
    const run = await portal({ data: prefs({ in_app_enabled: false }), server: { channel: false } }), { page, live } = run;
    const again = page.locator('#inAppOn');
    await again.waitFor();
    live.data = prefs({});
    await again.locator('button').click();
    await again.waitFor({ state: 'hidden' });
    assert.equal(saved(live).at(-1).in_app_enabled, true);
    await done(run);
  }

  // --- Two choices in quick succession: the later one starts from what the earlier one saved ---------------------------------
  // The server keeps the whole set, so a choice sent from an old copy would take the other one back.
  {
    const off = { in_app_enabled: false, quiet_hours_start: '23:00:00', quiet_hours_end: '07:00:00' };
    const kept = live => { const { in_app_enabled: notices, quiet_hours_start: from, quiet_hours_end: to } = live.data.notification_preferences; return [notices, from, to]; };
    const server = (body, live) => {
      if (body.action === 'update_notification_preferences') live.data = { ...live.data, notification_preferences: { ...body.data } };
    };
    // The answer to the first request of this kind comes only when the test says so.
    const slow = async (page, name, action) => {
      const seen = { count: 0 }, first = new Promise(resolve => { seen.answer = resolve; });
      await page.route(`**/functions/v1/${name}*`, async route => {
        const request = route.request();
        if (request.method() !== 'POST' || request.postDataJSON().action !== action) return route.fallback();
        seen.count += 1;
        if (seen.count === 1) await first;
        return route.fallback();
      });
      return seen;
    };
    const until = async (seen, count) => { for (let i = 0; seen.count < count && i < 100; i += 1) await new Promise(resolve => setTimeout(resolve, 50)); assert.equal(seen.count, count); };
    const hours = async page => {
      if (!await page.locator('#prefsForm').isVisible()) await row(page, 'quietHours').click();
      await page.locator('#prefQuietStart').fill('22:00');
      await page.locator('#prefQuietEnd').fill('08:00');
      await page.locator('#prefsForm [type=submit]').click();
    };

    // The hours are still on their way when the notices are switched on.
    let run = await portal({ data: prefs(off), server: { channel: false }, post: server }), { page, live, alerts } = run;
    let saves = await slow(page, 'customer-self', 'update_notification_preferences');
    await hours(page);
    await until(saves, 1);
    await page.locator('#inAppOn button').click();
    await page.waitForTimeout(300);
    assert.equal(saves.count, 1, 'the second choice waits for the answer to the first');
    saves.answer();
    await until(saves, 2);
    await page.locator('#inAppOn').waitFor({ state: 'hidden' });
    assert.deepEqual(kept(live), [true, '22:00', '08:00'], 'both choices are kept');
    await done(run);

    // The hours are still on their way when the alerts are switched on: saved later, they would switch the phone off again.
    ({ page, live, alerts } = run = await portal({ data: prefs(off), server: { channel: false }, post: server }));
    saves = await slow(page, 'customer-self', 'update_notification_preferences');
    await hours(page);
    await until(saves, 1);
    await page.locator('[data-alerts-on]').tap();
    await page.waitForTimeout(500);
    assert.deepEqual(alerts.consents(), [], 'the phone is entered only after the answer to the first choice');
    saves.answer();
    await page.locator('[data-alerts-off]').waitFor();
    assert.equal(alerts.consents().length, 1);
    await done(run);

    // The other way round: whoever switches alerts on also gets the notices again, and hours saved right after it keep them.
    ({ page, live, alerts } = run = await portal({ data: prefs(off), server: { channel: false }, post: server }));
    const consents = await slow(page, 'business-controls', 'push_consent');
    await page.locator('[data-alerts-on]').tap();
    await until(consents, 1);
    await hours(page);
    await page.waitForTimeout(300);
    assert.deepEqual(saved(live), [], 'the hours wait for the phone');
    live.data = prefs({ ...off, in_app_enabled: true });
    consents.answer();
    await page.locator('#prefsMsg.is-success').waitFor();
    assert.deepEqual(kept(live), [true, '22:00', '08:00']);

    // A choice that fails does not stop the next one.
    let refuse = true;
    await page.route('**/functions/v1/customer-self*', route => {
      if (route.request().method() !== 'POST' || !refuse) return route.fallback();
      refuse = false;
      return route.fulfill({ status: 503, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"error":"unavailable"}' });
    });
    await page.locator('#prefsForm [type=submit]').click();
    await page.locator('#prefsMsg.is-error').waitFor();
    await page.locator('#quietClear').click();
    await page.locator('#prefsMsg.is-success').waitFor();
    assert.deepEqual(kept(live), [true, null, null]);
    await done(run);
    console.log('✓ two choices in quick succession are both kept');
  }

  // --- The offer on the home page ----------------------------------------------------------------------------------------------
  {
    const run = await portal({ hash: '#overview' }), { page, offer, alerts, log } = run;
    await offer.waitFor();
    assert.deepEqual(await log(), [], 'an offer asks nothing by itself');
    assert.equal(alerts.sent.length, 0, 'and sends nothing');
    const order = await page.evaluate(() => {
      const top = selector => document.querySelector(selector).getBoundingClientRect().top;
      return top('#homeLoads') < top('#alertsOffer') && top('#alertsOffer') < top('.money-card');
    });
    assert.equal(order, true, 'the loads come first');
    assert.deepEqual(await fits(page), []);
    await offer.locator('[data-offer-on]').tap();
    await offer.waitFor({ state: 'hidden' });
    assert.deepEqual((await log()).filter(step => typeof step === 'string' && !step.startsWith('/')), ['asked', 'shown']);
    assert.equal(alerts.consents().length, 1);
    await page.locator('#toast.is-success:visible').waitFor();
    await page.reload();
    await page.locator('#homeLoads .load-card').first().waitFor();
    assert.equal(await offer.isVisible(), false, 'what is on is not offered');
    await go(page, 'settings');
    await page.locator('[data-alerts-off]').waitFor();
    await done(run);
  }
  {
    // A closed offer stays closed on this phone.
    const run = await portal({ hash: '#overview' }), { page, offer } = run;
    await offer.locator('[data-offer-close]').click();
    await offer.waitFor({ state: 'hidden' });
    assert.notEqual(await page.evaluate(() => document.activeElement?.tagName), 'BODY', 'the focus goes on in the page');
    await page.reload();
    await page.locator('#homeLoads .load-card').first().waitFor();
    assert.equal(await offer.isVisible(), false);
    await done(run);
  }
  {
    // A refusal says so where the customer is; the browser's final "no" is explained and not asked again.
    const run = await portal({ hash: '#overview', phone: { answer: 'default' } }), { page, offer, alerts } = run;
    await offer.locator('[data-offer-on]').tap();
    await offer.locator('[role=status]').filter({ hasText: 'Allow' }).waitFor();
    await page.evaluate(() => { window.phoneAnswers.answer = 'denied'; });
    await offer.locator('[data-offer-on]').tap();
    await offer.waitFor({ state: 'hidden' });
    await page.locator('#toast:visible').waitFor();
    assert.equal(alerts.sent.length, 0);
    await done(run);
  }
  for (const [name, options] of Object.entries({
    'nothing is on its way': { data: { ...customerPayload(), shipments: [], cargo_lines: customerPayload().cargo_lines.filter(line => line.stage === 'delivered') } },
    'the browser has blocked alerts': { phone: { permission: 'denied' } },
    'a browser without alerts': { phone: { push: false } },
    'a computer': { touch: false, width: 1280 },
  })) {
    const run = await portal({ hash: '#overview', ...options });
    await run.page.locator('#homeLoads > *').first().waitFor();
    await run.page.waitForFunction(() => window.GCDeviceAlerts);
    assert.equal(await run.offer.isVisible(), false, name);
    await done(run);
  }
  {
    // An iPhone outside the home screen: the offer leads to the three steps.
    const run = await portal({ hash: '#overview', phone: { push: false }, userAgent: IPHONE }), { page, offer } = run;
    await offer.locator('a[href="#settings"]').click();
    await page.locator('[data-alerts-note=install]').waitFor();
    await done(run);
    console.log('✓ the home page offers alerts while a load is on its way: one tap, or closed for good');
  }

  // --- The load has left: the notice opens its page, in three languages ---------------------------------------------------------
  {
    const data = customerPayload();
    data.cargo_lines = data.cargo_lines.map(line => line.load_id === 'L54' ? { ...line, stage: 'shipped', load_status: 'shipped', shipped_at: '2026-12-24T06:00:00Z' } : line);
    // As the server answers: the page of the load stands in the address of the notice, and nothing else names the load.
    const notice = (n, city, code, load) => ({ id: `00000000-0000-4000-8000-00000000000${n}`, kind: 'cargo_shipped', title: `بارەکەت لە ${city} بەڕێکەوت`, body: `بار \u2066${code}\u2069`,
      action_url: `/#load/${load}`, cargo_id: null, shipment_id: null, event_key: null, read_at: null, created_at: `2026-12-2${n}T06:00:00Z` });
    data.notifications = [notice(4, 'دوبەی', '54', 'L54'), notice(3, 'چین', 'CN-9', 'gone'), notice(2, 'ئەمریکا', 'US-2', 'gone2')];
    data.inbox = { customer: data.profile.id, filter: 'all', before: null, total: 3, unread: 3, cargo: 3, next: null };
    const run = await portal({ data, hash: '#notifications' }), { page } = run;
    const list = page.locator('#notificationList');
    await list.locator('article').first().waitFor();
    for (const [lang, width, texts] of [['ar', 320, ['غادرت شحنتك دبي', 'غادرت شحنتك الصين', 'غادرت شحنتك أمريكا', 'الشحنة 54']], ['en', 390, ['Your load left Dubai', 'Your load left China', 'Your load left the USA', 'Load 54']], ['ckb', 390, ['بارەکەت لە دوبەی بەڕێکەوت', 'بار 54']]]) {
      await page.setViewportSize({ width, height: 844 });
      await setSiteLanguage(page, lang);
      const all = await words(list);
      for (const text of texts) assert.ok(all.includes(text), `${lang}: ${text} in ${all}`);
    }
    await list.locator('article').first().locator('a').click();
    await page.locator('.view[data-view="load"]:visible').waitFor();
    assert.equal(await page.evaluate(() => location.hash), '#load/L54');
    await go(page, 'notifications');
    assert.equal(await list.locator('article').nth(1).locator('a').getAttribute('href'), '#cargo', 'a load that is no longer listed leads to all loads');
    await page.locator('.view[data-view="notifications"] a[href="#settings"]').click();
    await page.locator('#deviceAlerts h3:visible').waitFor();
    assert.ok(await page.evaluate(() => window.scrollY) < 5, 'the alerts are the first thing on that page');
    await done(run);
    console.log('✓ "your load has left" is translated and opens the page of that load');
  }

  // --- Every language, small and large screens -----------------------------------------------------------------------------------
  {
    const run = await portal({ data: prefs({ quiet_hours_start: '23:00:00', quiet_hours_end: '07:30:00' }), width: 320 }), { page } = run;
    for (const id of ['quietHours', 'profileFold', 'passwordFold']) await row(page, id).click();
    for (const [lang, width] of [['ar', 320], ['en', 360], ['ckb', 820], ['en', 1280]]) {
      await page.setViewportSize({ width, height: 900 });
      await setSiteLanguage(page, lang);
      assert.deepEqual(await fits(page), [], `${lang} at ${width}px`);
      assert.equal(await page.locator('.settings > details[open]').count(), 3, 'open rows stay open');
      const text = await page.locator('.settings').evaluate(node => {
        const copy = node.cloneNode(true);
        for (const own of copy.querySelectorAll('#setAbout, #profLang')) own.remove();
        return copy.textContent.replace(/\s+/g, ' ');
      });
      if (lang === 'en') assert.doesNotMatch(text, /[\u0600-\u06ff]/, 'one language per page');
      if (lang === 'ar') assert.doesNotMatch(text, /[ەێۆڕڵگچپژڤکی]/, 'no Kurdish letters in Arabic');
    }
    const box = await page.locator('.settings').boundingBox();
    assert.ok(box.width <= 660, 'the page stays narrow enough to read on a large screen');
    await done(run);
    console.log('✓ three languages from 320 to 1280 px, one language at a time');
  }
} finally {
  await browser.close();
}
