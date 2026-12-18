// Run on the local Pages preview (tests/harness/dev-server.mjs).
import assert from 'node:assert/strict';
import { launchStaffBrowser } from './harness/staff-page.mjs';
import { installMocks, seedSession } from './harness/mock-supabase.mjs';

const browser = await launchStaffBrowser();
const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
try {
  const context = await browser.newContext({
    baseURL, serviceWorkers: 'block', viewport: { width: 768, height: 1024 }, hasTouch: true, reducedMotion: 'reduce',
  });
  await context.route('**/*', route=>route.request().method()==='GET' && new URL(route.request().url()).origin===baseURL ? route.continue() : route.abort());
  await context.routeWebSocket('**/*', () => {});
  await seedSession(context, 'staff');
  const page = await context.newPage();
  await installMocks(page, { role: 'staff' });
  await page.route('**/api/ready*', route => route.fulfill({ json: { status: 'ready' } }));
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/staff-os-v5.html?tab=overview');
  await page.waitForFunction(() => window.__gcStaffEnhancementsLoaded);
  const menu = page.locator('#gcStaffMobileMenuButton');
  const drawer = page.locator('#gcStaffMobileDrawer');
  const dock = page.locator('#gcStaffMobileDock');
  const side = page.locator('.gc-side');
  for (const width of [768, 320, 390, 680, 681, 760, 761, 820, 900, 901, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const mobile = width <= 900;
    assert.equal(await dock.isVisible(), mobile, 'Dock visibility at ' + width);
    assert.equal(await menu.isVisible(), mobile, 'Menu visibility at ' + width);
    assert.equal(await side.isVisible(), !mobile, 'Sidebar visibility at ' + width);
    const body = await page.locator('#view').boundingBox();
    assert.ok(body.width >= width * (mobile ? .88 : .64), 'Content column is too narrow at ' + width);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  }
  await page.setViewportSize({ width: 768, height: 1024 });
  await menu.click();
  await drawer.locator('[data-mobile-tab="loads-dubai"]').click();
  await page.locator('#view .gl-region-card').waitFor();
  assert.ok(await drawer.isHidden());
  await dock.locator('[data-mobile-tab="shipments"]').click();
  await page.locator('#view [data-place="dubai"]').waitFor();
  await menu.click();
  await drawer.locator('.gc-staff-mobile-close').click();
  assert.ok(await drawer.isHidden());
  assert.ok(await menu.evaluate(el => document.activeElement === el));
  await menu.click();
  await page.keyboard.press('Escape');
  assert.equal(await menu.getAttribute('aria-expanded'), 'false');
  await menu.click();
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.waitForFunction(() => document.getElementById('gcStaffMobileDrawer').hidden);
  await side.locator('[data-tab="warehouses"]').click();
  await page.locator('#view [data-warehouse-place="erbil"]').waitFor();
  await page.setViewportSize({ width: 768, height: 1024 });
  assert.ok(await drawer.isHidden());
  assert.equal(await menu.getAttribute('aria-expanded'), 'false');
  assert.deepEqual(errors, []);
  console.log('Staff navigation passed at 12 widths, including tablet drawer, rotation and keyboard dismissal.');
} finally {
  await browser.close();
}
