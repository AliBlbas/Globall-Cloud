// Exercise the shipped Staff bundle. All identity, data and realtime calls stay isolated.
import { createRequire } from 'node:module';
import { installMocks, seedSession } from './mock-supabase.mjs';

const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
export function launchStaffBrowser() {
  return process.env.GC_BROWSER_ENGINE === 'webkit'
    ? playwright.webkit.launch()
    : playwright.chromium.launch({ executablePath: process.env.CHROMIUM_PATH || process.env.GC_CHROMIUM_EXECUTABLE });
}

export async function staffPage(browser, { tab, overrides, width = 390, timezoneId = 'Asia/Baghdad', beforeNavigate }) {
  const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
  const context = await browser.newContext({
    baseURL, viewport: { width, height: 844 }, hasTouch: true, isMobile: width <= 600,
    reducedMotion: 'reduce', serviceWorkers: 'block', timezoneId,
  });
  await context.route('**/*', route => {
    const request = route.request();
    return request.method() === 'GET' && new URL(request.url()).origin === baseURL
      ? route.continue() : route.abort();
  });
  await context.routeWebSocket('**/*', () => {});
  await seedSession(context, 'staff');
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const seen = await installMocks(page, { role: 'staff', overrides });
  await page.route('**/api/ready*', route => route.fulfill({ json: { status: 'ready', ok: true } }));
  if (beforeNavigate) await beforeNavigate(page);
  await page.goto('/staff-os-v5.html?tab=' + encodeURIComponent(tab));
  await page.waitForFunction(() => window.__gcStaffEnhancementsLoaded === true);
  await page.evaluate(() => document.fonts.ready);
  return { context, page, errors, seen };
}
