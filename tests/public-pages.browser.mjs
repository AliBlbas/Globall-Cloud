// npm run build, then serve the build using tests/harness/dev-server.mjs on port 8788.
// The public pages as visitors see them: every page in every language, on small and large phones and on a
// computer, by day and by night. The days are on the first screen, WhatsApp and sign-in stay in reach, the
// language goes along to the sign-in page, and nothing depends on JavaScript or on the browser's storage.
import assert from 'node:assert/strict';
import { launchStaffBrowser, onlySiteGet } from './harness/staff-page.mjs';
import { installMocks } from './harness/mock-supabase.mjs';
import { brokenKurdishType, unreadableIn } from './harness/readable.mjs';
import { LANGS, PAGES, pageUrl } from '../scripts/public-pages/render.mjs';

const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const browser = await launchStaffBrowser();
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const errors = [];
async function visitor(options = PHONE, role = 'anon') {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce', serviceWorkers: 'block', ...options });
  await context.route('**/*', onlySiteGet(baseURL));
  await context.routeWebSocket('**/*', () => {});
  const tab = async () => {
    const page = await context.newPage();
    page.setDefaultTimeout(13000);
    page.on('pageerror', error => errors.push(error.message));
    await installMocks(page, { role });
    return page;
  };
  return { context, tab, page: await tab() };
}
const signIn = { ckb: 'بەخێربێیت', ar: 'أهلاً بك', en: 'Welcome' };
const arrives = async (page, lang) => {
  await page.locator('#authTitle').getByText(signIn[lang], { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.lang), lang);
};

try {
  // --- Every page, on every screen ------------------------------------------------------------------------------
  const problems = [];
  for (const [width, height] of [[320, 640], [360, 740], [390, 844], [820, 1180], [1024, 768], [1280, 800]]) {
    const phone = width < 600;
    const { context, page } = await visitor({ ...(phone ? PHONE : {}), viewport: { width, height } });
    for (const lang of LANGS) for (const name of PAGES) {
      const at = `${pageUrl(lang, name)} ${width}px`;
      await page.goto(pageUrl(lang, name));
      await page.evaluate(() => document.fonts.ready.then(() => {}));
      for (const colorScheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme });
        for (const found of [...await page.evaluate(unreadableIn, 'body'), ...await page.evaluate(brokenKurdishType, 'body')]) problems.push(`${at} ${colorScheme}: ${found}`);
      }
      const seen = await page.evaluate(() => {
        const box = node => node.getBoundingClientRect(), shown = node => box(node).width > 1 && box(node).height > 1;
        const bar = document.querySelector('.actions');
        const first = { header: box(document.querySelector('header')).height, bar: box(bar).top, fixed: getComputedStyle(bar).position === 'fixed',
          days: [...document.querySelectorAll('[data-days]')].map(node => Math.round(box(node).bottom)) };
        const cut = [...document.querySelectorAll('h1, h2, h3, a, b, .label')].filter(node => shown(node) && node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).display !== 'inline').map(node => node.innerText.trim().slice(0, 40));
        const small = [...document.querySelectorAll('a')].filter(node => shown(node) && box(node).height < 43.5).map(node => `${node.innerText.trim().slice(0, 40)} ${Math.round(box(node).height)}px`);
        const beyond = (node, left, right) => shown(node) && (box(node).left < left - 1 || box(node).right > right + 1);
        const outside = [...[...document.querySelectorAll('body *')].filter(node => beyond(node, 0, innerWidth)),
          ...[...document.querySelectorAll('.wrap > *')].filter(node => beyond(node, box(node.parentNode).left, box(node.parentNode).right))].map(node => node.className || node.tagName);
        // Two parts of one row never touch: a word beside a number, an icon beside a word.
        const parts = node => [...node.childNodes].filter(child => child.nodeType === 1 || child.nodeValue.trim()).map(child => {
          const range = document.createRange(); range.selectNodeContents(child); return child.nodeType === 1 ? box(child) : range.getBoundingClientRect();
        }).filter(rect => rect.width > 1 && rect.height > 1);
        const crowded = [...document.querySelectorAll('.top .wrap, nav, h1, .way, .ways, .ways > span, .part, .button, .reach > *, footer p')].filter(node => {
          const rects = parts(node);
          return rects.some((a, i) => rects.slice(i + 1).some(b => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
        }).map(node => node.innerText.trim().replace(/\s+/g, ' ').slice(0, 40));
        scrollTo(0, document.documentElement.scrollHeight);
        return { ...first, cut, crowded, small, outside, sideways: document.documentElement.scrollWidth - innerWidth, end: Math.round(box(document.querySelector('footer p')).bottom), last: Math.round(box(bar).top) };
      });
      if (seen.sideways > 0 || seen.outside.length) problems.push(`${at}: sideways ${seen.sideways} ${[...new Set(seen.outside)]}`);
      if (seen.cut.length) problems.push(`${at}: cut off ${seen.cut}`);
      if (seen.crowded.length) problems.push(`${at}: runs together ${seen.crowded}`);
      if (seen.small.length) problems.push(`${at}: too small ${seen.small}`);
      if (seen.header > 72) problems.push(`${at}: the header takes ${seen.header}px`);
      if (seen.fixed !== phone) problems.push(`${at}: the two actions ${phone ? 'must stay in reach' : 'belong to the text'}`);
      if (phone && seen.end > seen.last) problems.push(`${at}: the end of the page is behind the actions (${seen.end} > ${seen.last})`);
      if (width >= 390 && ['services', 'dubai', 'china', 'usa'].includes(name)) {
        assert.ok(seen.days.length, at);
        const limit = phone ? seen.bar : height;
        if (seen.days.some(bottom => bottom > limit)) problems.push(`${at}: the days (${seen.days}) are below the first screen (${limit})`);
      }
    }
    await context.close();
  }
  assert.deepEqual(problems, []);
  console.log('✓ 18 pages read well from 320 to 1280 px, by day and by night, with the days on the first screen of a phone and a computer');

  // --- From language to language, and into the account ------------------------------------------------------------
  {
    const { context, page } = await visitor();
    await page.goto('/dubai-to-iraq/');
    assert.equal((await page.locator('h1').innerText()).replace(/\s+/g, ' ').includes('دوبەی'), true);
    await page.locator('[data-lang][lang="ar"]').tap();
    await page.waitForURL(baseURL + '/ar/dubai-to-iraq/');
    await page.locator('.tabs').getByText('الصين', { exact: true }).tap();
    await page.waitForURL(baseURL + '/ar/china-to-erbil/');
    await page.locator('.actions a[data-portal]').tap();
    await arrives(page, 'ar');
    await page.goto('/en/tracking/');
    await page.locator('.board a[href="/#track"]').tap();
    await page.locator('#trackId').waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'en');
    await page.goto('/pricing/');
    await page.locator('.actions a[data-portal]').tap();
    await arrives(page, 'ckb');
    await context.close();
  }
  {
    // The middle button opens a tab of its own. What that tab shows is up to the browser under test, so the sign-in
    // page is opened beside it: the language has to be there already.
    const { context, tab, page } = await visitor({ viewport: { width: 1280, height: 800 } });
    await page.goto('/en/services/');
    await page.locator('.enter').click({ button: 'middle' });
    const beside = await tab();
    await beside.goto(await page.locator('.enter').getAttribute('href'));
    await arrives(beside, 'en');
    await context.close();
  }
  {
    const { context, page } = await visitor();
    await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new DOMException('Storage unavailable', 'SecurityError'); }; });
    await page.goto('/ar/usa-to-erbil/');
    await page.locator('.actions a[data-portal]').tap();
    await page.locator('#authTitle').waitFor();
    await context.close();
  }
  console.log('✓ the language goes along to the sign-in page, which opens without storage too');

  // --- What a link names is what opens, once the customer has signed in ---------------------------------------------
  for (const [lang, name, hash, arrived] of [['ar', 'dubai', '#address/dubai', '#addressBook [data-address="dubai"]'],
    ['en', 'china', '#address/china-air', '#addressBook [data-address="china-air"]'], ['ckb', 'pricing', '#requests/quote', '#rateForm']]) {
    const { context, page } = await visitor(PHONE, 'customer');
    await page.goto(pageUrl(lang, name));
    await page.locator(`main a[href="/${hash}"]`).tap();
    await arrives(page, lang);
    await page.locator('#loginId').fill('GC-1005');
    await page.locator('#loginPassword').fill('Synthetic-only-1');
    await page.locator('#loginSubmit').tap();
    await page.locator(arrived).waitFor();
    assert.equal(await page.evaluate(() => document.documentElement.lang), lang);
    await context.close();
  }
  console.log('✓ the address with the own code and the price calculator open right after signing in');

  // --- Without JavaScript ------------------------------------------------------------------------------------------
  {
    const context = await browser.newContext({ baseURL, ...PHONE, javaScriptEnabled: false, serviceWorkers: 'block' });
    await context.route('**/*', onlySiteGet(baseURL));
    const page = await context.newPage();
    await page.goto('/en/dubai-to-iraq/');
    for (const text of ['6–10', '3–5', 'Al Mulla Warehouses', '+971 50 720 6201', '10:30–19:30']) assert.ok(await page.getByText(text).first().isVisible(), text);
    await page.locator('[data-lang][lang="ckb"]').tap();
    await page.waitForURL(baseURL + '/dubai-to-iraq/');
    assert.ok(await page.getByText('کۆگای دوبەی', { exact: true }).isVisible());
    await context.close();
  }
  console.log('✓ every fact and link is there without JavaScript');
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
