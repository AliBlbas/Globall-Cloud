// Exercise the shipped Staff bundle. All identity, data and realtime calls stay isolated.
import { createRequire } from 'node:module';
import { installMocks, seedSession } from './mock-supabase.mjs';

const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PACKAGE || 'playwright');
export function launchStaffBrowser({ chromiumArgs = [] } = {}) {
  return process.env.GC_BROWSER_ENGINE === 'webkit'
    ? playwright.webkit.launch()
    : playwright.chromium.launch({ args: chromiumArgs, executablePath: process.env.CHROMIUM_PATH || process.env.GC_CHROMIUM_EXECUTABLE });
}

// Chromium 141 can collect a Promise returned across CDP while it is loading
// a message bundle. Start the switch in the page and verify the rendered locale.
export async function setSiteLanguage(page, lang) {
  await page.evaluate(code => { void window.GCLocale.set(code); }, lang);
  await page.waitForFunction(code => {
    const root = document.documentElement;
    return window.GCLocale?.lang === code && window.GCLocale.hasMessages &&
      root.lang === code && root.dir === (code === 'en' ? 'ltr' : 'rtl');
  }, lang, { timeout: 9500 });
}

// Chromium 141 loses the answer of a page promise when it cleans its memory just after the
// promise is kept. Playwright then reports a navigation that never happened. Opening a load
// draws a whole page, so only start it and wait for the page that staff see.
export async function openLoad(page, id) {
  await page.evaluate(load => { void window.gcCargoKit.openLoad(load); }, id);
  await page.locator(`[data-work-load="${id}"]`).waitFor();
}

// Exercise the real Pages headers under HTTPS in WebKit, without a remote server or TLS exceptions.
// Only an explicitly selected synthetic origin is mapped to the local, read-only fixture.
export function assetOrigin(baseURL) {
  return baseURL === 'https://globall-local.test' ? 'http://127.0.0.1:8788' : baseURL;
}

export function onlySiteGet(baseURL, fixture) {
  // CSS comparisons use independent loopback ports for the two builds.
  if (fixture && (baseURL !== 'https://globall-local.test' || !/^http:\/\/127\.0\.0\.1:\d+$/.test(fixture))) {
    throw new Error('Only a loopback preview can supply synthetic assets');
  }
  const origin=fixture || assetOrigin(baseURL);
  return async route => {
    const request=route.request(), url=new URL(request.url());
    if(request.method()!=='GET'||url.origin!==baseURL) return route.abort();
    if(url.protocol==='blob:'||origin===baseURL) return route.continue();
    const r=await fetch(origin+url.pathname+url.search,{redirect:'manual'});
    const headers=Object.fromEntries(r.headers);
    delete headers['transfer-encoding'];
    delete headers.connection;
    return route.fulfill({status:r.status,headers,body:Buffer.from(await r.arrayBuffer())});
  };
}

export async function staffPage(browser, { tab, overrides, width = 390, timezoneId = 'Asia/Baghdad', beforeNavigate, fixture }) {
  const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
  const context = await browser.newContext({
    baseURL, viewport: { width, height: 844 }, hasTouch: true, isMobile: width <= 600,
    reducedMotion: 'reduce', serviceWorkers: 'block', timezoneId,
  });
  await context.route('**/*',onlySiteGet(baseURL, fixture));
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
