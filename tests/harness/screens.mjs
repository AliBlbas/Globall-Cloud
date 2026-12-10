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
  { name: 'portal-login', role: 'anon', url: '/', },
  { name: 'portal-home', role: 'customer', url: '/#overview' },
  { name: 'portal-shipments', role: 'customer', url: '/#shipmentsSection' },
  { name: 'staff-login', role: 'anon', url: '/staff' },
  { name: 'staff-home', role: 'staff', url: '/staff' },
  { name: 'track', role: 'anon', url: '/track' },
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
    await installMocks(page, { role: shot.role });
    await page.goto(base + shot.url, { waitUntil: 'load' });
    await page.waitForTimeout(Number(process.env.SETTLE_MS || 3500));
    const file = path.join(outDir, `${shot.name}-${vp}.png`);
    await page.screenshot({ path: file, fullPage: process.env.FULL === '1', animations: 'disabled', timeout: 90000 }).catch((e) => errors.push(`screenshot: ${e.message.split('\n')[0]}`));
    report.push({ shot: `${shot.name}-${vp}`, errors: errors.slice(0, 8), sameOriginRequests: requests.length });
    await context.close();
  }
}
await browser.close();
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
