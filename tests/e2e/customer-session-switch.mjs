#!/usr/bin/env node
/* Portal session-boundary smoke. All API responses are synthetic, including
 * auth; apart from first-party static assets, every browser request is blocked. */
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { onlySiteGet } from '../harness/staff-page.mjs';

const site = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const getStatic = onlySiteGet(site);
const pkg = process.env.PLAYWRIGHT_PACKAGE;
if (!pkg) throw new Error('PLAYWRIGHT_PACKAGE is required');
const { chromium, webkit } = await import(pathToFileURL(resolve(pkg, 'index.mjs')).href);
const localHttp = new URL(site).protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(site).hostname);
const fixture = `(() => {
  const key = 'gc-session-fixture';
  const session = () => {
    const id = localStorage.getItem(key);
    return id ? { user: { id, user_metadata: {} }, access_token: 'fixture-' + id } : null;
  };
  const fetchOriginal = window.fetch.bind(window);
  window.fetch = (input, init) => new URL(input, location.href).pathname === '/functions/v1/customer-self'
    ? fetchOriginal('/__portal-fixture/customer', init)
    : fetchOriginal(input, init);
  const mockSDK = { createClient: () => {
    let change;
    const auth = {
      getSession: async () => ({ data: { session: session() }, error: null }),
      onAuthStateChange: (fn) => { change = fn; queueMicrotask(() => fn('INITIAL_SESSION', session())); },
      signOut: async () => { localStorage.removeItem(key); change?.('SIGNED_OUT', null); return { error: null }; }
    };
    addEventListener('storage', (e) => { if (e.key === key) change?.(e.newValue ? 'SIGNED_IN' : 'SIGNED_OUT', session()); });
    return { auth, channel: () => ({ on() { return this; }, subscribe(fn) { fn('SUBSCRIBED'); return this; } }), removeChannel: async () => {} };
  } };
  // Serve the pinned SDK unmodified. Only the fixture controls auth across tabs.
  Object.defineProperty(window, 'supabase', { get: () => mockSDK, set() {} });
})();`;
const engines = (process.env.GC_BROWSER_ENGINES || 'chromium,webkit').toLowerCase().split(',').map((x) => x.trim());

for (const [name, engine] of Object.entries({ chromium, webkit })) {
  if (!engines.includes(name)) continue;
  const browser = await engine.launch({ args: name === 'chromium' ? ['--no-sandbox', '--disable-dev-shm-usage'] : [] });
  let heldResponse, sawFirst;
  const canFinishFirst = new Promise((resolve) => { heldResponse = resolve; });
  const firstRequest = new Promise((resolve) => { sawFirst = resolve; });
  try {
    const context = await browser.newContext({
      serviceWorkers: 'block', viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true,
    });
    await context.addInitScript({ content: fixture });
    await context.routeWebSocket('**/*', () => {});
    await context.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== site || request.method() !== 'GET') return route.abort();
      if (localHttp && request.resourceType() === 'document') {
        const response = await route.fetch();
        const headers = { ...response.headers() };
        if (headers['content-security-policy']) headers['content-security-policy'] = headers['content-security-policy'].replace(/(?:^|;)\s*upgrade-insecure-requests\s*(?=;|$)/g, '');
        delete headers['strict-transport-security'];
        return route.fulfill({ response, headers });
      }
      if (url.pathname !== '/__portal-fixture/customer') return getStatic(route);
      const authorization = request.headers().authorization;
      if (authorization === 'Bearer fixture-A') { sawFirst(); await canFinishFirst; }
      if (!['Bearer fixture-A', 'Bearer fixture-B'].includes(authorization)) return route.abort();
      const id = authorization.endsWith('-A') ? 'A' : 'B';
      // A profile alone is a partial read. Both accounts must have valid, distinct
      // snapshots so this tests session isolation even if the old response arrives late.
      const account = {
        ok: true, profile: { id: 'customer-' + id, name: 'SYNTHETIC CUSTOMER ' + id, code: id === 'A' ? 'GC-0001' : 'GC-0002' },
        shipments: [], cargo_lines: [], invoices: [], payments: [], notifications: [],
      };
      try { await route.fulfill({ status: 200, json: account }); }
      catch { /* A may already have been aborted by the new session. */ }
    });
    const control = await context.newPage();
    await control.goto(`${site}/robots.txt`);
    await control.evaluate(() => localStorage.setItem('gc-session-fixture', 'A'));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${site}/`, { waitUntil: 'domcontentloaded' });
    await Promise.race([firstRequest, page.waitForTimeout(8000).then(() => { throw Error('First fixture request was not made'); })]);
    await control.evaluate(() => localStorage.setItem('gc-session-fixture', 'B'));
    await page.waitForFunction(() => document.getElementById('sideName')?.textContent === 'SYNTHETIC CUSTOMER B', undefined, { timeout: 12000 });
    heldResponse();
    await page.waitForTimeout(150);
    assert.equal(await page.locator('#sideName').textContent(), 'SYNTHETIC CUSTOMER B');
    assert.equal(await page.getByText('SYNTHETIC CUSTOMER A', { exact: true }).count(), 0);
    await control.evaluate(() => localStorage.removeItem('gc-session-fixture'));
    await page.locator('#loginForm').waitFor({ state: 'visible', timeout: 12000 });
    assert.equal(await page.getByText('SYNTHETIC CUSTOMER B', { exact: true }).count(), 0, 'old private data must leave the DOM');
    assert.equal(await page.locator('#appView').isVisible(), false);
    assert.deepEqual(errors, []);
    console.log(`PASS ${name}: a second tab can switch accounts while the first request is pending; sign-out clears the old workspace.`);
    await context.close();
  } finally {
    heldResponse();
    await browser.close();
  }
}
