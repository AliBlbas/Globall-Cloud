// npm run build, then serve the build using tests/harness/dev-server.mjs on port 8788.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';

const longTracking = 'DXB-2026-' + '0123456789'.repeat(6);
const items = [
  { id: 'a', location: 'Dubai', notification_status: 'notified', gc_code: 'GC-1234', account_linked: true },
  { id: 'b', location: 'uae', notification_status: 'account_unlinked', scan_code: longTracking, gc_code: 'GC-3099' },
  { id: 'c', location: 'دوبەی', notification_status: 'failed', cartons: [{ gc_code: 'GC-4502' }], label_metadata: { tracking_number: 'SCAN-X123' } },
  { id: 'd', location: 'China', notification_status: 'pending', gc_code: 'GC-5123' },
];
let receipts = items;
const browser = await launchStaffBrowser();
try {
  const { page, errors, seen } = await staffPage(browser, {
    tab: 'overview', overrides: { 'fn:warehouse-receiving/': () => ({ items: receipts }) },
  });
  const switchTheme = async theme => {
    const html = page.locator('html');
    if (await html.getAttribute('data-gc-theme') !== theme) {
      await page.locator('#wsOptionsButton').click();
      await page.locator('button[data-staff-theme]').first().click();
    }
    await page.waitForFunction(theme => document.documentElement.dataset.gcTheme === theme, theme);
  };
  // WCAG contrast for ordinary text on the solid panel surfaces.
  const checkContrast = async (container, text) => {
    const ratio = await page.locator(container).first().evaluate((el, selector) => {
      const luminance = css => {
        const [r, g, b] = css.match(/[0-9.]+/g).slice(0, 3).map(value => {
          const v = Number(value) / 255;
          return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
        });
        return .2126 * r + .7152 * g + .0722 * b;
      };
      const a = luminance(getComputedStyle(el.querySelector(selector)).color);
      const b = luminance(getComputedStyle(el).backgroundColor);
      return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    }, text);
    assert.ok(ratio >= 4.5, container + ' ' + text + ' contrast ' + ratio);
  };
  await page.locator('[data-ws-space=follow]').click();
  await page.locator('.gc-dashboard-quick').waitFor();
  for (const theme of ['light', 'dark']) {
    await switchTheme(theme);
    await page.locator('[data-ws-space=tools]').click();
    await page.locator('.gc-action-center-title').waitFor();
    await checkContrast('.gc-action-center', '.gc-action-center-title');
    if (theme === 'light') await checkContrast('.topbar', '.top-title strong');
    await page.locator('[data-ws-space=follow]').click();
    assert.ok(await page.locator('.gc-dashboard-quick button').evaluateAll(buttons =>
      buttons.length > 0 && buttons.every(el => el.offsetHeight >= 44 && el.scrollWidth <= el.clientWidth + 1)));
  }
  await page.evaluate(() => window.gcStaffLoadTab('alerts'));
  const cards = page.locator('#gcDubaiAlertList article');
  const filter = page.locator('#gcDubaiAlertFilter');
  const search = page.locator('#gcDubaiAlertSearch');
  await cards.first().waitFor();
  assert.equal(await filter.inputValue(), 'action');
  assert.equal(await cards.count(), 2);
  assert.deepEqual(await page.locator('.gc-live-wh-metric strong').allTextContents(), ['3','1','1','1']);
  for (const theme of ['light', 'dark']) {
    await switchTheme(theme);
    await checkContrast('.gc-live-wh-metric', 'small');
    await checkContrast('.gc-live-wh-metric', 'strong');
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      const problem = await page.evaluate(() =>
        [...document.querySelectorAll('html,#view,.gc-live-wh-card,.gc-live-wh-details b,.gc-live-wh-metric,.gc-live-wh-toolbar')]
          .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className || el.tagName));
      assert.deepEqual(problem, [], theme + ' overflow at ' + width);
      const cols = await page.locator('.gc-live-wh-metrics').evaluate(el => getComputedStyle(el).gridTemplateColumns.split(' ').length);
      assert.equal(cols, width > 1100 ? 4 : 2);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await filter.selectOption('registered');
  assert.equal(await cards.count(), 1);
  assert.match(await cards.first().innerText(), /GC-1234/);
  await filter.selectOption('all');
  assert.equal(await cards.count(), 3);
  for (const query of ['gc-4502','scan-x123',longTracking]) {
    await search.fill(query);
    assert.equal(await cards.count(), 1, query);
    assert.ok((await cards.first().textContent()).toLowerCase().includes(query.toLowerCase()));
  }
  await search.fill('GC-5123');
  assert.equal(await cards.count(), 0);
  await page.locator('[data-dubai-alert-reset]').click();
  assert.equal(await cards.count(), 3);
  assert.equal(await search.inputValue(), '');
  assert.ok(await search.evaluate(el => el === document.activeElement));

  receipts = [items[0]];
  await page.locator('#gcDubaiAlertRefresh').click();
  await page.locator('#gcDubaiAlertCount').filter({ hasText: '1 / 1' }).waitFor();
  assert.equal(await filter.inputValue(), 'all');
  assert.equal(await cards.count(), 1);
  // Never hide a later receipt for the same GC, including a reused label.
  const dismissed = [items[0], items[1]].map(item => ({
    ...item, label_metadata: { staff_alert_dismissal: { receipt_id: item.id, dismissed_at: '2026-12-17T19:00:00Z' } }
  }));
  receipts = dismissed;
  await page.locator('#gcDubaiAlertRefresh').click();
  await page.locator('#gcDubaiAlertCount').filter({ hasText: '0 / 0' }).waitFor();
  assert.equal(await cards.count(), 0);
  assert.match(await page.locator('.gc-live-wh-empty h3').innerText(), /ئاگادارییەکی/);
  receipts = [...dismissed, { ...dismissed[0], id: 'subsequent-receipt' }];
  await page.locator('#gcDubaiAlertRefresh').click();
  await page.locator('[data-dubai-alert-receipt="subsequent-receipt"]').waitFor();
  assert.equal(await cards.count(), 1);
  assert.match(await cards.first().innerText(), /GC-1234/);
  assert.match(await page.locator('#gcDubaiAlertCount').innerText(), /1 \/ 1/);
  receipts = [];
  await page.locator('#gcDubaiAlertRefresh').click();
  await page.locator('.gc-live-wh-empty [data-dubai-alert-open-warehouse]').waitFor();
  assert.equal(await cards.count(), 0);
  // An incomplete service response must not be presented as an empty warehouse.
  receipts = null;
  await page.locator('#gcDubaiAlertRefresh').click();
  await page.locator('#view [data-retry]').waitFor();
  assert.equal(await page.locator('.gc-live-wh-empty').count(), 0);
  receipts = items;
  await page.locator('#view [data-retry]').click();
  await cards.first().waitFor();
  assert.equal(await cards.count(), 2);
  assert.deepEqual(seen.filter(path => /^(POST|PUT|PATCH|DELETE) /.test(path)), []);
  assert.deepEqual(errors, []);
  console.log('Staff themes and Dubai alert filters, search, empty states, and receipt scope passed.');
} finally {
  await browser.close();
}
