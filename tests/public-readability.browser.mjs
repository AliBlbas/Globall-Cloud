// npm run build, then serve the build using tests/harness/dev-server.mjs on port 8788.
// The pages people see before they sign in, on a phone and on a computer: readable text,
// unbroken Kurdish letters, no sideways scrolling, and links that are big enough to tap.
import assert from 'node:assert/strict';
import { launchStaffBrowser, onlySiteGet } from './harness/staff-page.mjs';
import { installMocks } from './harness/mock-supabase.mjs';
import { brokenKurdishType, unreadableIn } from './harness/readable.mjs';

const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const pages = {
  '/': '#authView', '/#track': '#authView', '/staff-os-v5.html': '#loginBtn',
  '/services/': 'h1', '/pricing/': 'h1', '/tracking/': 'h1', '/china-to-erbil/': 'h1', '/dubai-to-iraq/': 'h1', '/usa-to-erbil/': 'h1',
};
const browser = await launchStaffBrowser();
const problems = [];
try {
  for (const width of [390,1280]) {
    for (const [path, ready] of Object.entries(pages)) {
      const context = await browser.newContext({
        baseURL, viewport:{width,height:844}, isMobile:width < 600, hasTouch:width < 600, reducedMotion:'reduce', serviceWorkers:'block',
      });
      await context.route('**/*', onlySiteGet(baseURL));
      await context.routeWebSocket('**/*', () => {});
      const page = await context.newPage();
      page.setDefaultTimeout(13000);
      const report = found => { for (const problem of found) problems.push(`${path} ${width}px: ${problem}`); };
      page.on('pageerror', error => report(['page error ' + error.message]));
      await installMocks(page, { role:'customer' });
      await page.goto(path);
      await page.locator(`${ready}:visible`).first().waitFor();
      await page.evaluate(async () => { await document.fonts.ready; document.querySelectorAll('details').forEach(d => { d.open = true; }); });
      report(await page.evaluate(unreadableIn, 'body'));
      report(await page.evaluate(brokenKurdishType, 'body'));
      if (width < 600) report(await page.evaluate(() => {
        const found = [];
        if (document.documentElement.scrollWidth > innerWidth) found.push('scrolls sideways');
        for (const el of document.querySelectorAll('button,summary,select,.public-about-grid a,input:not([type=hidden],[type=checkbox],[type=radio])')) {
          if (!el.checkVisibility({ checkOpacity:true, checkVisibilityCSS:true })) continue;
          const box = el.getBoundingClientRect();
          if (box.width && box.height < 43.5) found.push(`too small: «${(el.innerText || el.id).trim().slice(0,40)}» ${Math.round(box.height)}px high`);
        }
        return found;
      }));
      await context.close();
    }
  }
} finally { await browser.close(); }
assert.deepEqual([...new Set(problems)], []);
console.log('Public pages and both sign-in screens are readable and easy to tap.');
