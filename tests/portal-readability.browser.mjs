// npm run build, then serve the build using tests/harness/dev-server.mjs on port 8788.
// On a phone, in both themes: every text and icon button of the customer portal is readable,
// and the controls customers use most are big enough to tap.
import assert from 'node:assert/strict';
import { launchStaffBrowser, onlySiteGet } from './harness/staff-page.mjs';
import { installMocks, seedSession } from './harness/mock-supabase.mjs';
import { brokenKurdishType, unreadableIn } from './harness/readable.mjs';

const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const views = ['overview','shipments','cargo','warehouse','requests','finance','messages','notifications','settings'];

// WCAG and Apple both treat 44px as a comfortable touch target. Checkboxes and radios sit in
// a larger label, and links inside a sentence follow the line height.
function smallTargets() {
  const out = [];
  for (const el of document.querySelectorAll('#appView :is(button,summary,select,a.btn,a.link,input:not([type=hidden],[type=checkbox],[type=radio],[type=file]))')) {
    if (!el.checkVisibility({ checkOpacity:true, checkVisibilityCSS:true })) continue;
    const box = el.getBoundingClientRect();
    if (box.right <= 0 || box.left >= innerWidth) continue;
    if (box.height < 43.5 || box.width < 40) {
      const text = (el.getAttribute('aria-label') || el.innerText || '').trim().replace(/\s+/g,' ').slice(0,40);
      out.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''} «${text}» ${Math.round(box.width)}x${Math.round(box.height)}`);
    }
  }
  return out;
}

const browser = await launchStaffBrowser();
const problems = [];
try {
  for (const theme of ['light','dark']) {
    const context = await browser.newContext({
      baseURL, viewport:{width:390,height:844}, isMobile:true, hasTouch:true,
      reducedMotion:'reduce', serviceWorkers:'block', timezoneId:'Asia/Baghdad',
    });
    await context.route('**/*', onlySiteGet(baseURL));
    await context.routeWebSocket('**/*', () => {});
    await seedSession(context, 'customer');
    const page = await context.newPage();
    page.setDefaultTimeout(13000);
    page.on('pageerror', error => problems.push(theme + ' page error: ' + error.message));
    await installMocks(page, { role:'customer' });
    await page.goto('/');
    await page.locator('#appView:visible').waitFor();
    if (theme === 'dark') await page.locator('[data-theme-toggle]:visible').first().click();
    for (const view of views) {
      await page.evaluate(name => { location.hash = name; }, view);
      await page.locator(`#appView [data-view="${view}"]:visible`).waitFor();
      await page.waitForTimeout(350);
      for (const problem of await page.evaluate(unreadableIn, 'body')) problems.push(`${theme} ${view}: ${problem}`);
      if (theme === 'light') {
        for (const problem of await page.evaluate(smallTargets)) problems.push(`${view} too small: ${problem}`);
        for (const problem of await page.evaluate(brokenKurdishType, 'body')) problems.push(`${view}: ${problem}`);
      }
    }
    await context.close();
  }
} finally { await browser.close(); }
assert.deepEqual([...new Set(problems)], []);
console.log('Customer portal text, icons and touch targets passed on a phone in both themes.');
