// Alerts on the customer's phone: one tap asks the browser, registers this phone and shows the first alert.
// The portal, its pages and the clicks are real. The browser's push service and the account are stand-ins:
// no subscription and no alert ever leaves this test. GC_LOCAL_WORKER=1 also registers the real worker on loopback.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { launchStaffBrowser, onlySiteGet, setSiteLanguage } from './harness/staff-page.mjs';
import { customerPayload, installMocks, sessionFor } from './harness/mock-supabase.mjs';
import { device, fakeAlertService, fakePhone, IN_90_DAYS, IPHONE, SIGNER } from './harness/phone-alerts.mjs';

const browser = await launchStaffBrowser(), baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8798').origin;
const workerCode = readFileSync('app/alerts/worker.js', 'utf8');
const NEWS = { ckb: /بار/, ar: /شحن/, en: /load/ };

// --- What a phone shows when an alert arrives ------------------------------------------------------------------
for (const lang of ['ar', 'en', 'ckb', 'invalid']) {
  const listeners = {}, messages = [], windows = [];
  const self = { addEventListener: (name, fn) => listeners[name] = fn, location: new URL(baseURL + '/app/alerts/worker.js?lang=' + lang),
    registration: { showNotification: async (title, data) => messages.push([title, data]) }, clients: { openWindow: async u => windows.push(u) } };
  runInNewContext(workerCode, { self, URL });
  let wait, closed = false;
  listeners.push({ waitUntil: p => wait = p, get data() { throw Error('Payload should not be read'); } });
  await wait;
  const shown = lang === 'invalid' ? 'ckb' : lang;
  assert.equal(messages.length, 1);
  assert.equal(messages[0][1].lang, shown);
  assert.match(messages[0][1].body, NEWS[shown], 'the alert says that it is about a load');
  assert.doesNotMatch(messages[0][1].body, /\d|\$/, 'no code, day or amount on the lock screen');
  listeners.notificationclick({ waitUntil: p => wait = p, notification: { close() { closed = true; } } });
  await wait;
  assert.equal(closed, true);
  assert.deepEqual(windows, [baseURL + '/#notifications']);
  assert.deepEqual(Object.keys(listeners), ['push', 'notificationclick']);
}

async function portal({ phone = {}, server = {}, userAgent, width = 390, hash = '#settings', data = customerPayload() } = {}) {
  const context = await browser.newContext({ baseURL, viewport: { width, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce',
    serviceWorkers: 'block', timezoneId: 'Asia/Baghdad', ...(userAgent ? { userAgent } : {}) });
  await context.route('**/*', onlySiteGet(baseURL));
  await context.routeWebSocket('**/*', () => {});
  // Signed in once: a session written on every page load would hide a sign-out.
  await context.addInitScript(session => {
    if (localStorage.getItem('test-signed-in')) return;
    localStorage.setItem('test-signed-in', 'true');
    localStorage.setItem('sb-ahslifnthiwfkmaswjno-auth-token', JSON.stringify(session));
  }, sessionFor('customer'));
  const page = await context.newPage(), errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(11000);
  await fakePhone(page, phone);
  await installMocks(page, { role: 'customer', overrides: { 'fn:customer-self': data } });
  const account = await fakeAlertService(page, server);
  await page.goto('/' + hash);
  await page.locator('.view:visible').waitFor();
  const root = page.locator('#deviceAlerts');
  return { context, page, root, account, errors, consents: account.consents, log: () => page.evaluate(() => window.phoneLog),
    // The card stands before the server has answered. Wait for that answer where a step depends on it.
    read: () => page.locator('#deviceAlerts:not([aria-busy])').waitFor(),
    on: root.locator('[data-alerts-on]'), off: root.locator('[data-alerts-off]'), message: root.locator('[role=status]') };
}
const fits = page => page.evaluate(() => {
  const wide = [...document.querySelectorAll('html, .settings, .settings *')].filter(x => x.clientWidth && x.scrollWidth > x.clientWidth + 2);
  return wide.map(x => [x.tagName, x.className]);
});
const done = async ({ context, errors }) => { assert.deepEqual(errors, []); await context.close(); };
const names = log => log.map(step => Array.isArray(step) ? step[0] : step);

try {
  if (process.env.GC_LOCAL_WORKER === '1') {
    assert.equal(new URL(baseURL).hostname, '127.0.0.1');
    const real = await browser.newContext({ baseURL, serviceWorkers: 'allow' });
    const page = await real.newPage();
    await page.goto('/robots.txt');
    const result = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.register('/app/alerts/worker.js?lang=en', { scope: '/app/alerts/', updateViaCache: 'none' });
      if (!reg.active) await new Promise((resolve, reject) => {
        const timer = setTimeout(reject, 6000);
        reg.installing.addEventListener('statechange', ev => { if (ev.target.state === 'activated') { clearTimeout(timer); resolve(); } });
      });
      const scope = reg.scope, uncontrolled = !navigator.serviceWorker.controller, removed = await reg.unregister();
      return { scope, uncontrolled, removed };
    });
    assert.deepEqual(result, { scope: baseURL + '/app/alerts/', uncontrolled: true, removed: true });
    await real.close();
    console.log('✓ the real worker takes only its own scope and controls no page');
  }

  // --- One tap ----------------------------------------------------------------------------------------------------
  {
    const run = await portal(), { page, root, on, off, log, consents, account: { sent } } = run;
    await on.waitFor();
    await run.read();
    assert.equal(await root.locator('input, form').count(), 0, 'no box to tick and nothing to fill in');
    assert.match(await root.innerText(), /90/, 'the card says for how long, before the tap');
    assert.deepEqual(await log(), [], 'nothing is asked or registered on its own');
    assert.equal(consents().length, 0);
    const before = sent.length;
    await on.tap();
    await off.waitFor();
    assert.deepEqual(names(await log()), ['asked', '/app/alerts/worker.js?lang=ckb', 'subscribed', 'shown'], 'the question comes first, during the tap; the first alert comes last');
    assert.deepEqual((await log())[1][1], { scope: '/app/alerts/', updateViaCache: 'none' });
    assert.deepEqual((await log())[2], ['subscribed', true, 65]);
    assert.deepEqual(sent.slice(before).map(([action]) => action), ['push_status', 'push_consent'], 'a fresh key, then the consent');
    const [consent] = consents();
    assert.equal(consents().length, 1);
    assert.deepEqual([consent.enable, consent.consent, consent.language, consent.signer], [true, 'device-v1', 'ckb', SIGNER]);
    const first = await page.evaluate(() => window.firstAlert);
    assert.equal(first.title, 'Globall Cloud');
    assert.match(first.body, /بار/);
    assert.deepEqual([first.lang, first.dir, first.tag], ['ckb', 'rtl', 'gc-account-update'], 'the next real alert takes the place of this one');
    assert.match(await root.innerText(), new RegExp(IN_90_DAYS.slice(0, 7)), 'the card says until when');
    assert.doesNotMatch(await root.innerHTML(), /push\.apple/, 'the address of the phone is not on the page');
    assert.equal(await page.evaluate(() => document.activeElement?.closest('#deviceAlerts') !== null), true, 'the focus stays in the card');
    assert.deepEqual(await fits(page), []);

    // The page is opened again: the card knows it before the server answers.
    let release; run.account.hold = new Promise(resolve => { release = resolve; });
    await page.reload();
    await root.locator('.pill.ok').waitFor();
    assert.equal(await on.count(), 0, 'no button to switch on what is on');
    release(); run.account.hold = null;
    await off.waitFor();

    // Off again.
    await off.tap();
    await on.waitFor();
    assert.deepEqual(consents().at(-1), { enable: false, key: consent.key, endpoint: consent.endpoint });
    assert.equal((await log()).at(-1), 'removed');
    assert.equal(await root.locator('.pill.ok').count(), 0);
    await page.reload();
    await on.waitFor();
    await done(run);
    console.log('✓ one tap: question, phone, consent and a first alert; known after a reload; one tap switches it off');
  }

  // --- The server answers while the finger is on the button ---------------------------------------------------------
  {
    const run = await portal(), { page, root, on, off, account } = run;
    await on.waitFor();
    await run.read();
    let release; account.hold = new Promise(resolve => { release = resolve; });
    await page.reload();
    await on.waitFor();
    const pressed = await on.elementHandle();
    await page.locator('#deviceAlerts[aria-busy]').waitFor();
    release(); account.hold = null;
    await run.read();
    assert.equal(await pressed.evaluate(button => button.isConnected), true, 'the button under the finger stays the same one, so the tap counts');
    await pressed.evaluate(button => button.click());
    await off.waitFor();
    await done(run);
  }

  // --- Two taps, a refusal and a server that does not answer --------------------------------------------------------
  {
    const run = await portal(), { page, on, off, log, consents } = run;
    await on.waitFor();
    await on.evaluate(button => { button.click(); button.click(); });
    await off.waitFor();
    assert.equal(consents().length, 1, 'two quick taps register one phone');
    assert.equal(names(await log()).filter(step => step === 'asked').length, 1);
    await done(run);
  }
  {
    const run = await portal({ phone: { answer: 'default' } }), { page, on, off, message, log, consents } = run;
    await on.waitFor();
    await on.tap();
    await message.filter({ hasText: 'Allow' }).waitFor();
    assert.deepEqual(names(await log()), ['asked'], 'without a yes nothing is registered');
    assert.equal(consents().length, 0);
    assert.equal(await on.isEnabled(), true, 'the question can be asked again');
    await page.evaluate(() => { window.phoneAnswers.answer = 'denied'; });
    await on.tap();
    await run.root.locator('[data-alerts-note=blocked]').waitFor();
    assert.equal(await on.count(), 0, 'a browser that said no does not ask again');
    assert.equal(consents().length, 0);
    await done(run);
  }
  {
    let failing = 'push_consent';
    const run = await portal({ server: { fail: action => action === failing } }), { page, on, off, message, log, consents } = run;
    await on.waitFor();
    await on.tap();
    await message.filter({ hasText: /./ }).waitFor();
    await on.waitFor();
    assert.equal((await log()).at(-1), 'removed', 'no half-registered phone stays behind');
    assert.equal(names(await log()).includes('shown'), false, 'no first alert for a phone that is not registered');
    await page.reload();
    await on.waitFor();
    failing = 'push_status';
    await on.tap();
    await message.filter({ hasText: /./ }).waitFor();
    assert.deepEqual(names(await log()), ['asked']);
    failing = '';
    await on.tap();
    await off.waitFor();
    assert.equal(consents().length, 2);
    await done(run);
    console.log('✓ two taps register once; a refusal and a failure say what to do and leave nothing behind');
  }

  // --- The account is left while the answer is on its way --------------------------------------------------------------
  {
    let release;
    const run = await portal(), { page, on, account, consents } = run;
    await on.waitFor();
    account.hold = new Promise(resolve => { release = resolve; });
    await on.tap();
    await page.waitForFunction(() => window.phoneLog.includes('asked'));
    await page.locator('#accountCard [data-logout]').click();
    await page.locator('#authView:visible').waitFor();
    release();
    await page.waitForTimeout(300);
    assert.equal(consents().length, 0, 'a late answer registers nothing for an account that was left');
    await done(run);
  }
  {
    const run = await portal(), { page, on, off } = run;
    const kept = () => page.evaluate(() => [localStorage.getItem('gc-alerts-on'), JSON.parse(localStorage.getItem('test-subscription'))]);
    await on.tap();
    await off.waitFor();
    assert.ok((await kept()).every(Boolean));
    await page.locator('#accountCard [data-logout]').click();
    await page.locator('#authView:visible').waitFor();
    assert.deepEqual(await kept(), [null, null], 'signing out makes this phone silent');
    await done(run);
    console.log('✓ signing out ends the alerts of this phone, also while an answer is on its way');
  }

  // --- Phones that need something else first ------------------------------------------------------------------------
  {
    const run = await portal({ phone: { push: false }, userAgent: IPHONE }), { page, root, on } = run;
    await root.locator('[data-alerts-note=install] li').nth(2).waitFor();
    assert.equal(await on.count(), 0);
    assert.match(await root.innerText(), /Add to Home Screen/);
    for (const [lang, width, word] of [['ar', 320, 'الشاشة الرئيسية'], ['en', 480, 'Home Screen'], ['ckb', 360, 'شاشەی سەرەکی']]) {
      await page.setViewportSize({ width, height: 844 });
      await setSiteLanguage(page, lang);
      await root.getByText(word).first().waitFor();
      assert.deepEqual(await fits(page), [], lang);
    }
    await done(run);
    const home = await portal({ phone: { standalone: true }, userAgent: IPHONE });
    await home.on.waitFor();
    assert.equal(await home.root.locator('[data-alerts-note]').count(), 0, 'on the home screen the button is enough');
    await done(home);
    const blocked = await portal({ phone: { permission: 'denied' } });
    await blocked.root.locator('[data-alerts-note=blocked]').waitFor();
    assert.equal(await blocked.on.count(), 0);
    await done(blocked);
    const inApp = await portal({ phone: { push: false } });
    await inApp.root.locator('[data-alerts-note=unsupported]').filter({ hasText: 'Chrome' }).waitFor();
    assert.equal(await inApp.on.count(), 0);
    await done(inApp);
    console.log('✓ iPhone in Safari: three steps; on the home screen: the button; blocked and unsupported browsers: what to do');
  }

  // --- Other phones of the same customer, and a service that is not running ---------------------------------------------
  {
    const run = await portal({ server: { devices: [device(1), device(2, { language: 'en' })] } }), { page, root, on, consents, account } = run;
    const others = root.locator('details');
    await others.waitFor();
    assert.match(await others.locator('summary').innerText(), /2/);
    assert.equal(await on.isVisible(), true, 'this phone is still off');
    await others.locator('summary').click();
    await others.locator('[data-alerts-stop]').first().click();
    await page.waitForFunction(() => document.querySelectorAll('#deviceAlerts [data-alerts-stop]').length === 1);
    assert.deepEqual(consents(), [{ enable: false, key: device(1).id, endpoint: null }]);
    assert.equal(await others.getAttribute('open') !== null, true, 'the list stays open');
    account.devices = [1, 2, 3, 4, 5].map(n => device(n));
    await on.tap();
    await run.message.filter({ hasText: '5' }).waitFor();
    assert.equal(consents().length, 1, 'a sixth phone is not registered');
    for (const [lang, width] of [['ar', 320], ['en', 480], ['ckb', 390]]) {
      await page.setViewportSize({ width, height: 844 });
      await setSiteLanguage(page, lang);
      assert.deepEqual(await fits(page), [], lang);
      assert.equal(await others.getAttribute('open') !== null, true, 'the list stays open in ' + lang);
    }
    await done(run);
    const quiet = await portal({ server: { ready: false } });
    await quiet.root.locator('[data-alerts-note=pause]').waitFor();
    assert.equal(await quiet.on.count(), 0);
    await done(quiet);
    console.log('✓ other phones can be switched off here; five are the limit; a stopped service is said plainly');
  }
} finally {
  await browser.close();
}
