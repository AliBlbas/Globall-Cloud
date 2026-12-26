// The Staff page downloads the messages of the chosen language only (scripts/locale-split.mjs):
// one file at start, one file the first time another language is chosen, none to go back,
// and a failed download is asked for once more, as other static files are.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage, assetOrigin, setSiteLanguage } from './harness/staff-page.mjs';

const origin = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const served = await (await fetch(new URL('/staff-os-v5.html', assetOrigin(origin)))).text();
const tag = served.match(/<script src="\/app\/messages-loader\.js\?v=[^"]+"((?: data-gc-messages-(?:ckb|ar|en)="[^"]+")+)><\/script>/);
assert.ok(tag, 'the Staff page loads its messages through the loader');
const file = Object.fromEntries([...tag[1].matchAll(/data-gc-messages-(ckb|ar|en)="(\/app\/[^"?]+)\?v=/g)].map(([, code, path]) => [code, path]));
assert.deepEqual(Object.keys(file), ['ckb', 'ar', 'en']);
const loader = '/app/messages-loader.js';
const runtime = '/app/site-locale.js';
const watched = new Set([loader, runtime, '/app/messages-staff.js', ...Object.values(file)]);
const arabicScript = /[ء-ۓ]/;
const kurdishOnly = /[پچڤڕڵۆێەکگژی]/;

const browser = await launchStaffBrowser();
// `fail` names how many first requests for a path fail.
async function open({ saved, fail = {} } = {}) {
  const requests = [];
  const opened = await staffPage(browser, {
    tab: 'overview',
    beforeNavigate: async page => {
      if (saved) await page.addInitScript(code => localStorage.setItem('gc-site-language', code), saved);
      await page.addInitScript(() => document.addEventListener('DOMContentLoaded', () => {
        window.__gcLocaleAtParse = { lang: window.GCLocale?.lang, messages: window.GCLocale?.hasMessages };
      }, { once: true }));
      await page.route(url => url.origin === origin && watched.has(url.pathname), async route => {
        const url = new URL(route.request().url());
        const before = requests.filter(request => request.path === url.pathname).length;
        requests.push({ path: url.pathname, retry: url.searchParams.get('gc_asset_retry') });
        if (before < (fail[url.pathname] || 0)) await route.fulfill({ status: 503, contentType: 'text/plain', body: 'Temporary outage' });
        else await route.fallback();
      });
    },
  });
  const tries = path => requests.filter(request => request.path === path).map(request => request.retry);
  const downloaded = () => requests.map(request => request.path).sort();
  return { ...opened, tries, downloaded };
}
const expected = (...paths) => paths.sort();

try {
  {
    const { page, context, errors, downloaded } = await open();
    await page.waitForFunction(() => window.GCLocale?.hasMessages);
    assert.deepEqual(await page.evaluate(() => window.__gcLocaleAtParse), { lang: 'ckb', messages: true },
      'the messages run with the other deferred scripts, before the page finishes loading');
    assert.deepEqual(downloaded(), expected(runtime, loader, file.ckb), 'only the Sorani messages at start');
    const picker = page.locator('[data-site-lang]:visible');
    await picker.selectOption('ar');
    await page.waitForFunction(() => window.GCLocale.lang === 'ar');
    const arabic = await page.innerText('#pageTitle');
    assert.match(arabic, arabicScript);
    assert.doesNotMatch(arabic, kurdishOnly);
    await picker.selectOption('en');
    await page.waitForFunction(() => window.GCLocale.lang === 'en');
    assert.doesNotMatch(await page.innerText('#pageTitle'), arabicScript);
    // A language already loaded is shown at once.
    assert.equal(await page.evaluate(() => { void window.GCLocale.set('ar'); return window.GCLocale.lang; }), 'ar');
    assert.equal(await page.evaluate(() => { void window.GCLocale.set('ckb'); return window.GCLocale.lang; }), 'ckb');
    assert.equal(await picker.inputValue(), 'ckb');
    assert.deepEqual(downloaded(), expected(runtime, loader, file.ckb, file.ar, file.en), 'one download per language');
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('One messages file at start, one per new language, none to switch back.');

  {
    const { page, context, errors, downloaded } = await open({ saved: 'en' });
    await page.waitForFunction(() => window.GCLocale?.hasMessages);
    assert.deepEqual(await page.evaluate(() => window.__gcLocaleAtParse), { lang: 'en', messages: true });
    assert.doesNotMatch(await page.innerText('#pageTitle'), arabicScript);
    assert.deepEqual(downloaded(), expected(runtime, loader, file.en), 'a saved language downloads only its own messages');
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('A saved language is the only one downloaded, and it is ready before the page finishes loading.');

  for (const failed of [loader, runtime]) {
    const { page, context, errors, tries } = await open({ saved: 'en', fail: { [failed]: 1 } });
    await page.waitForFunction(() => window.GCLocale?.hasMessages && document.documentElement.lang === 'en');
    assert.doesNotMatch(await page.innerText('#pageTitle'), arabicScript);
    if (failed === loader) {
      // The loader is not asked for again: the runtime downloads the language itself.
      assert.deepEqual(tries(loader), [null]);
      assert.deepEqual(tries(file.en), ['1']);
    } else {
      // The messages that ran before the runtime left their rows for it.
      assert.deepEqual(tries(runtime), [null, '1']);
      assert.deepEqual(tries(file.en), [null]);
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('The messages are restored when the loader or the language runtime fails once.');

  {
    const { page, context, errors, tries } = await open({ fail: { [file.ar]: 2 } });
    await page.waitForFunction(() => window.GCLocale?.hasMessages);
    const title = await page.innerText('#pageTitle');
    // Observe completion in the page. Chromium may collect a Promise returned
    // across CDP when a large language bundle is loaded.
    await page.evaluate(() => { void window.GCLocale.set('ar').then(lang => { window.__attemptedLocale = lang; }); });
    await page.waitForFunction(() => !!window.__attemptedLocale);
    assert.equal(await page.evaluate(() => window.__attemptedLocale), 'ckb', 'the page keeps its language');
    assert.deepEqual(tries(file.ar), [null, '1']);
    assert.equal(await page.locator('[data-site-lang]:visible').inputValue(), 'ckb');
    assert.equal(await page.innerText('#pageTitle'), title);
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'ckb');
    await setSiteLanguage(page, 'ar');
    assert.equal(await page.locator('[data-site-lang]:visible').inputValue(), 'ar', 'a later choice tries again');
    assert.deepEqual(tries(file.ar), [null, '1', null]);
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('A language whose messages cannot be downloaded leaves the page as it was until it is chosen again.');
} finally {
  await browser.close();
}
