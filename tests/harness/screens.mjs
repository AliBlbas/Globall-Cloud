// Capture Customer Portal and Staff Console screenshots against the local preview
// server with a mocked Supabase backend.
// Usage: node tests/harness/screens.mjs <outDir> [baseUrl]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
import fs from 'node:fs';
import path from 'node:path';
import { installMocks, seedSession } from './mock-supabase.mjs';

const outDir = process.argv[2] || 'screens';
const base = process.argv[3] || 'http://localhost:8788';
fs.mkdirSync(outDir, { recursive: true });

const SHOTS = [
  { name: 'portal-login', role: 'anon', url: '/' },
  { name: 'portal-track-id', role: 'anon', url: '/track?id=GC-2026-4F7A21C9' },
  { name: 'portal-track-gc-code', role: 'anon', url: '/?id=GC-1005' },
  { name: 'portal-overview', role: 'customer', url: '/#overview' },
  { name: 'portal-shipments', role: 'customer', url: '/#shipmentsSection' },
  { name: 'portal-shipment', role: 'customer', url: '/#shipments', action: async (page) => { await page.locator('#shipmentList [data-load^="shipment/"] .load-open').first().click(); await page.waitForTimeout(700); } },
  { name: 'portal-load', role: 'customer', url: '/#load/L53' },
  { name: 'portal-prealerts-form', role: 'customer', url: '/#requests', action: async (page) => { await page.locator('[data-request-mode="track"]').click(); await page.locator('#preNums').fill('NEW123456\nJTE111222333'); await page.locator('#prealertForm button[type=submit]').click(); await page.waitForSelector('#preResult:not([hidden])'); } },
  { name: 'portal-receipt', role: 'customer', url: '/#receipt/r1' },
  { name: 'portal-requests', role: 'customer', url: '/#requests' },
  { name: 'portal-finance', role: 'customer', url: '/#finance' },
  { name: 'portal-messages', role: 'customer', url: '/#messages' },
  { name: 'portal-notifications', role: 'customer', url: '/#notifications' },
  { name: 'portal-settings', role: 'customer', url: '/#settings' },
  { name: 'portal-dark', role: 'customer', url: '/#overview', action: async (page) => { await page.locator('[data-theme-toggle]').first().click(); await page.waitForTimeout(400); } },
  { name: 'staff-login', role: 'anon', url: '/staff' },
  { name: 'staff-home', role: 'staff', url: '/staff' },
  { name: 'staff-loads', role: 'staff', url: '/staff-os-v5.html?tab=loads' },
  { name: 'staff-load-detail', role: 'staff', url: '/staff-os-v5.html?tab=loads', action: async (page) => { await page.locator('tr[data-load]').nth(1).click(); await page.waitForSelector('.gl-lines'); await page.waitForTimeout(300); } },
  { name: 'staff-load-receive', role: 'staff', url: '/staff-os-v5.html?tab=loads', action: async (page) => { await page.locator('[data-receive]').first().click(); await page.locator('#glGc').fill('GC-1005'); await page.waitForSelector('.gl-customer b'); await page.waitForTimeout(200); } },
  { name: 'staff-load-receipt-done', role: 'staff', url: '/staff-os-v5.html?tab=loads', action: async (page) => { await page.locator('[data-receive]').first().click(); await page.locator('#glGc').fill('GC-1005'); await page.locator('.gl-submit').click(); await page.waitForSelector('.gl-done'); await page.waitForTimeout(200); } },
  { name: 'staff-load-item', role: 'staff', url: '/staff-os-v5.html?tab=loads', action: async (page) => { await page.locator('tr[data-load]').nth(1).click(); await page.waitForSelector('.gl-lines'); await page.locator('[data-open]').first().click(); await page.waitForSelector('.gl-gallery'); await page.waitForTimeout(300); } },
  { name: 'staff-prealerts', role: 'staff', url: '/staff-os-v5.html?tab=loads', action: async (page) => { await page.locator('[data-prealerts]').click(); await page.waitForSelector('[data-pre-row]'); } },
  { name: 'staff-load-rates', role: 'staff', url: '/staff-os-v5.html?tab=loads', action: async (page) => { await page.locator('[data-rates]').click(); await page.waitForSelector('[data-save-type]'); await page.waitForTimeout(200); } },
  { name: 'not-found', role: 'anon', url: '/no-such-page' },
];

const only = process.env.SHOTS ? new Set(process.env.SHOTS.split(',')) : null;
const viewports = (process.env.VIEWPORTS || 'desktop,mobile').split(',');
const browser = await chromium.launch();
const report = [];
for (const shot of SHOTS) {
  if (only && !only.has(shot.name)) continue;
  for (const vp of viewports) {
    const context = await browser.newContext(vp === 'mobile'
      ? { ...devices['iPhone 13'], serviceWorkers: 'block' }
      : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
    await seedSession(context, shot.role);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 200)}`); });
    const requests = [];
    page.on('request', (r) => { const u = new URL(r.url()); if (u.origin === new URL(base).origin) requests.push(u.pathname); });
    const seen = await installMocks(page, { role: shot.role });
    const response = await page.goto(base + shot.url, { waitUntil: 'load' });
    await page.waitForTimeout(Number(process.env.SETTLE_MS || 3500));
    if (shot.action) await shot.action(page).catch((e) => errors.push(`action: ${e.message.split('\n')[0]}`));
    const file = path.join(outDir, `${shot.name}-${vp}.png`);
    await page.screenshot({ path: file, fullPage: process.env.FULL === '1', animations: 'disabled', timeout: 90000 }).catch((e) => errors.push(`screenshot: ${e.message.split('\n')[0]}`));
    const overflow = await page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth)).catch(() => -1);
    report.push({ shot: `${shot.name}-${vp}`, status: response?.status(), url: page.url().replace(base, ''), errors: errors.slice(0, 8), thirdParty: seen.thirdParty, horizontalOverflowPx: overflow, sameOriginRequests: requests.length });
    await context.close();
  }
}
await browser.close();
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
