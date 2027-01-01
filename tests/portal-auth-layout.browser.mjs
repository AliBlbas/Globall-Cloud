// Run after npm run build with tests/harness/dev-server.mjs on port 8788.
import assert from 'node:assert/strict';
import { launchStaffBrowser, onlySiteGet } from './harness/staff-page.mjs';
import { installMocks, seedSession } from './harness/mock-supabase.mjs';

const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const browser = await launchStaffBrowser();
try {
  const context = await browser.newContext({ baseURL, reducedMotion: 'reduce', serviceWorkers: 'block' });
  await context.route('**/*', onlySiteGet(baseURL));
  await context.routeWebSocket('**/*', () => {});
  const page = await context.newPage();
  await installMocks(page);
  await page.goto('/');
  await page.locator('#loginPanel').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.locator('#tabTrack').click();
  assert.equal(new URL(page.url()).hash,'#track');
  await page.reload();
  await page.locator('#trackPanel').waitFor();
  await page.evaluate(() => { location.hash='auth'; });
  await page.locator('#loginPanel').waitFor();
  await page.evaluate(() => { location.hash='track'; });
  await page.locator('#trackPanel').waitFor();
  await page.locator('#tabLogin').click();
  assert.equal(new URL(page.url()).hash,'#auth');
  await page.reload();
  await page.locator('#loginPanel').waitFor();
  for (const [width, height] of [[320, 568], [375, 667], [390, 844], [430, 932], [760, 900], [761, 900], [1024, 768], [1440, 900]]) {
    await page.setViewportSize({ width, height });
    for (const tab of ['Login', 'Track']) {
      await page.locator('#tab' + tab).click();
      await page.locator(tab === 'Login' ? '#loginPanel' : '#trackPanel').waitFor();
      const layout = await page.evaluate(() => ({
        extra: document.documentElement.scrollHeight - document.querySelector('#authView').offsetHeight,
        overflow: document.documentElement.scrollWidth - innerWidth,
        staffLink: document.querySelector('.auth-foot a[href="/staff"]').getBoundingClientRect().height,
        appLink: document.querySelector('.auth-foot a[href="/app/"]').getBoundingClientRect().height,
      }));
      assert.equal(layout.extra, 0, tab + ' has space below the footer at ' + width);
      assert.equal(layout.overflow, 0, tab + ' overflows at ' + width);
      assert.ok(layout.staffLink >= 44, 'Staff link needs a 44px tap target');
      assert.ok(layout.appLink >= 44, 'App link needs a 44px tap target');
    }
  }
  assert.deepEqual(await page.locator('.route-node text').evaluateAll(nodes =>
    nodes.map(node => getComputedStyle(node).stroke)), ['none', 'none', 'none']);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#trackId').fill('GC-2026-4F7A21C9');
  await page.locator('#trackSubmit').click();
  await page.locator('#trackResult article').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  await page.locator('.auth-foot a[href="/staff"]').click();
  assert.equal(new URL(page.url()).pathname, '/staff');
  await page.locator('#loginEmail').waitFor();
  await page.close();

  await seedSession(context, 'customer');
  const customer = await context.newPage();
  await installMocks(customer, { role: 'customer' });
  await customer.setViewportSize({ width: 390, height: 844 });
  await customer.goto('/#settings');
  await customer.locator('[data-view="settings"] [data-logout]').waitFor();
  await customer.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
  const button = await customer.locator('[data-view="settings"] [data-logout]').boundingBox();
  const bar = await customer.locator('.tabbar').boundingBox();
  assert.ok(bar && button && button.y + button.height <= bar.y, 'The tab bar covers the sign-out button');
  console.log('Portal login, tracking, route labels, Staff link and signed-in navigation passed.');
} finally {
  await browser.close();
}
