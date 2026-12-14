#!/usr/bin/env node
/*
 * Read-only Customer Portal smoke in Chromium and WebKit, with responsive checks.
 * Every Supabase request is intercepted: synthetic tracking replies or held/aborted.
 * No request is ever continued to the backend, and no credentials are used.
 */
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const site = (process.env.GC_SITE_URL || 'https://globall-cloud.pages.dev').replace(/\/$/, '');
const root = process.env.PLAYWRIGHT_PACKAGE;
if (!root) throw new Error('PLAYWRIGHT_PACKAGE is required');
const { chromium, webkit } = await import(pathToFileURL(resolve(root, 'index.mjs')).href);
// GC_BROWSER_ENGINES=chromium (or webkit) limits a local run to the installed engines; CI runs both.
const wanted = (process.env.GC_BROWSER_ENGINES || 'chromium,webkit').toLowerCase().split(',').map((x) => x.trim());
const engines = [{ name: 'Chromium', type: chromium }, { name: 'WebKit', type: webkit }]
  .filter((engine) => wanted.some((name) => engine.name.toLowerCase().startsWith(name)));
if (!engines.length) throw new Error('GC_BROWSER_ENGINES did not select a supported engine');
const siteOrigin = new URL(site).origin;
const CANONICAL = 'https://globall-cloud.pages.dev/';
const allowedHosts = new Set([new URL(site).host, 'ahslifnthiwfkmaswjno.supabase.co', 'static.cloudflareinsights.com', 'cloudflareinsights.com']);
const widths = [320, 360, 390, 430, 768];
const failures = [];

const visibleState = () => {
  const visible = (el) => {
    if (!el) return false;
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    return !el.closest('[hidden]') && s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0.05 && r.width > 0 && r.height > 0;
  };
  const fontPx = (el) => (el ? parseFloat(getComputedStyle(el).fontSize) : 0);
  const tabs = [...document.querySelectorAll('[data-auth-tab]')];
  const password = document.getElementById('loginPassword');
  const toggle = document.querySelector('[data-toggle-password="loginPassword"]');
  const p = password.getBoundingClientRect(), t = toggle.getBoundingClientRect();
  const style = getComputedStyle(password);
  return {
    language: document.documentElement.lang,
    direction: document.documentElement.dir,
    title: document.title,
    canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '',
    ogImage: document.querySelector('meta[property="og:image"]')?.getAttribute('content') || '',
    portalStyles: [...document.styleSheets].some((sheet) => (sheet.href || '').includes('/app/portal.css') && sheet.cssRules.length > 50),
    authVisible: visible(document.getElementById('authView')),
    loginVisible: visible(document.getElementById('loginForm')),
    trackVisible: visible(document.getElementById('trackForm')),
    trackValue: document.getElementById('trackId')?.value || '',
    lead: document.getElementById('authLead')?.textContent.trim() || '',
    selectedTab: tabs.find((tab) => tab.getAttribute('aria-selected') === 'true')?.dataset.authTab || '',
    tabs: tabs.map((tab) => ({ id: tab.id, selected: tab.getAttribute('aria-selected'), tabIndex: tab.tabIndex })),
    focused: document.activeElement?.id || '',
    tabHeights: tabs.map((tab) => tab.getBoundingClientRect().height),
    passwordControl: { width: t.width, height: t.height, pressed: toggle.getAttribute('aria-pressed'), type: password.type, controls: toggle.getAttribute('aria-controls'), label: toggle.getAttribute('aria-label') },
    // The LTR input's text starts left; the RTL wrapper puts the eye on the right.
    passwordPadding: { direction: style.direction, left: parseFloat(style.paddingLeft), right: parseFloat(style.paddingRight), eyeAtRight: t.right <= p.right + 1 && t.left >= p.left + p.width / 2, reserved: parseFloat(style.paddingRight) >= p.right - t.left },
    inputFonts: ['loginId', 'loginPassword', 'trackId'].map((id) => fontPx(document.getElementById(id))),
    skipLink: Boolean(document.querySelector('a.skip-link[href="#main"]')),
    overflow: Math.max(0, Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth),
  };
};
const roving = (state, selected, focused) => state?.selectedTab === selected && state.focused === focused
  && state.tabs?.length === 2 && state.tabs.every((tab) => tab.selected === String(tab.id === (selected === 'login' ? 'tabLogin' : 'tabTrack'))
    && tab.tabIndex === (tab.selected === 'true' ? 0 : -1));
const passwordLayout = (state) => state?.passwordControl?.width >= 44 && state.passwordControl.height >= 44
  && state.passwordPadding?.direction === 'ltr' && state.passwordPadding.eyeAtRight
  && state.passwordPadding.right > state.passwordPadding.left && state.passwordPadding.reserved;

for (const engine of engines) {
  const browser = await engine.type.launch({ headless: true, args: engine.name === 'Chromium' ? ['--no-sandbox', '--disable-dev-shm-usage'] : [] });
  try {
    const localHttps = new URL(site).protocol === 'https:' && ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(site).hostname);
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, screen: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', ignoreHTTPSErrors: localHttps });
    const page = await context.newPage();
    const pageErrors = [], assetErrors = [], foreignRequests = [], unexpectedBackendRequests = [];
    // WebKit honors production HTTPS upgrades even on loopback. Adapt only the
    // HTTP local fixture; deployed HTTPS responses and all other CSP stay intact.
    if (new URL(site).protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(site).hostname)) {
      const host = new URL(site).host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      await context.route(new RegExp(`^https?://${host}/`), async (route) => {
        const request = route.request();
        if (request.resourceType() !== 'document' && new URL(request.url()).protocol === 'http:') return route.continue();
        // Redirect destinations can bypass routing, so also serve any localhost
        // subresources upgraded by that redirect's CSP from the HTTP fixture.
        const response = await route.fetch({ url: request.url().replace(/^https:/, 'http:'), maxRedirects: 0 });
        // WebKit cannot fulfill redirect statuses. Let the actual first-party
        // redirect happen, then adapt the final HTML request through this route.
        if (response.status() >= 300 && response.status() < 400) return route.continue();
        const headers = { ...response.headers() };
        if (headers['content-security-policy']) headers['content-security-policy'] = headers['content-security-policy'].replace(/(?:^|;)\s*upgrade-insecure-requests\s*(?=;|$)/g, '');
        delete headers['strict-transport-security'];
        await route.fulfill({ response, headers });
      });
    }
    let held = 0, synthetic = 0, trackingMode = 'hold', release;
    const gate = new Promise((done) => { release = done; });
    page.on('pageerror', (e) => pageErrors.push(String(e?.stack || e).slice(0, 700)));
    page.on('request', (r) => { try { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && !allowedHosts.has(u.host)) foreignRequests.push(u.href); } catch {} });
    page.on('response', (r) => { try { const u = new URL(r.url()); if (u.origin === siteOrigin && r.status() >= 400 && r.request().resourceType() !== 'document') assetErrors.push({ url: u.pathname, status: r.status() }); } catch {} });
    // Catch every Supabase host, not only the current project. Never use route.continue().
    await context.route(/^https?:\/\/[^/]*\.supabase\.co\//, async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/functions/v1/public-track' && trackingMode === 'not-found') {
        synthetic++;
        await route.fulfill({ status: 404, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ error: 'Synthetic shipment not found' }) });
        return;
      }
      held++;
      if (url.pathname !== '/functions/v1/public-track') unexpectedBackendRequests.push(url.pathname);
      await gate;
      try { await route.abort(); } catch {}
    });

    const result = { engine: engine.name };
    try {
      await page.goto(`${site}/?mobile-smoke=20261215`, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForFunction(() => {
        const form = document.getElementById('loginForm');
        return form && !form.closest('[hidden]') && form.getBoundingClientRect().height > 0;
      }, undefined, { timeout: 20000 });
      await page.evaluate(() => document.fonts.ready);
      result.login = await page.evaluate(visibleState);
      const landmark = page.getByRole('main', { name: 'بەخێربێیت', exact: true });
      result.landmark = await landmark.count() === 1 && await landmark.isVisible()
        && await landmark.getByRole('heading', { name: 'بەخێربێیت', level: 1, exact: true }).count() === 1;

      await page.locator('#tabLogin').focus();
      await page.keyboard.press('ArrowLeft');
      result.arrowLeft = await page.evaluate(visibleState);
      await page.keyboard.press('Tab');
      result.trackNextTab = await page.evaluate(visibleState);
      await page.locator('#tabTrack').focus();
      await page.keyboard.press('Home');
      result.home = await page.evaluate(visibleState);
      await page.keyboard.press('Tab');
      result.loginNextTab = await page.evaluate(visibleState);
      await page.locator('#tabLogin').focus();
      await page.keyboard.press('End');
      result.end = await page.evaluate(visibleState);
      await page.keyboard.press('ArrowLeft');
      result.arrowWrap = await page.evaluate(visibleState);

      const toggle = page.locator('[data-toggle-password="loginPassword"]');
      await toggle.focus();
      await page.keyboard.press('Space');
      result.passwordShown = (await page.evaluate(visibleState)).passwordControl;
      await page.keyboard.press('Space');
      result.passwordHidden = (await page.evaluate(visibleState)).passwordControl;
      await page.locator('#loginSubmit').tap();
      result.emptyLogin = await page.evaluate(() => ({ focused: document.activeElement?.id, idInvalid: document.getElementById('loginId').getAttribute('aria-invalid'), passwordInvalid: document.getElementById('loginPassword').getAttribute('aria-invalid'), message: document.getElementById('loginMsg').textContent.trim() }));
      await page.locator('#loginId').fill('GC-1005');
      await page.locator('#loginSubmit').tap();
      result.missingPasswordFocus = await page.evaluate(() => document.activeElement?.id);
      await page.locator('#loginId').fill('');

      await page.locator('#tabTrack').tap({ timeout: 5000 });
      result.trackTab = await page.evaluate(visibleState);
      result.trackLandmark = await page.getByRole('main', { name: 'بەدواداچوونی بار', exact: true }).isVisible();
      await page.locator('#trackSubmit').tap();
      result.emptyTrack = await page.evaluate(() => ({ focused: document.activeElement?.id, invalid: document.getElementById('trackId').getAttribute('aria-invalid'), message: document.getElementById('trackMsg').textContent.trim(), role: document.getElementById('trackMsg').getAttribute('role'), live: document.getElementById('trackMsg').getAttribute('aria-live') }));
      result.requestsAfterEmptyForms = held + synthetic;

      trackingMode = 'not-found';
      await page.locator('#trackId').fill('GC-2026-SYNTHETIC404');
      result.trackInvalidCleared = await page.locator('#trackId').getAttribute('aria-invalid') === null;
      await page.locator('#trackSubmit').tap();
      await page.waitForFunction(() => document.getElementById('trackMsg').textContent.includes('هیچ بارێک بەم ژمارەیە نەدۆزرایەوە'), undefined, { timeout: 5000 });
      result.notFound = await page.evaluate(() => ({ message: document.getElementById('trackMsg').textContent.trim(), enabled: !document.getElementById('trackSubmit').disabled, busy: document.getElementById('trackSubmit').getAttribute('aria-busy'), empty: !document.getElementById('trackResult').children.length }));

      // Hold an intercepted request through the real 12s deadline: no timing monkey-patch.
      trackingMode = 'hold';
      await page.locator('#trackId').fill('GC-2026-SYNTHETICSLOW');
      const beforeSlow = held;
      await page.locator('#trackSubmit').tap();
      await page.waitForFunction(() => document.getElementById('trackSubmit').disabled && document.getElementById('trackSubmit').getAttribute('aria-busy') === 'true', undefined, { timeout: 5000 });
      result.slowLoading = await page.locator('#trackMsg').textContent() === 'بارەکەت دەگەڕێین…';
      await page.waitForFunction(() => document.getElementById('trackMsg').textContent.includes('وەڵامەکە درەنگ بوو'), undefined, { timeout: 16000 });
      result.slow = await page.evaluate(() => ({ message: document.getElementById('trackMsg').textContent.trim(), enabled: !document.getElementById('trackSubmit').disabled, busy: document.getElementById('trackSubmit').getAttribute('aria-busy'), empty: !document.getElementById('trackResult').children.length }));
      result.slowIntercepted = held === beforeSlow + 1;

      // Reuse this fixture for cheap layout checks instead of multiplying 12s deadlines.
      result.responsive = [];
      for (const width of widths) {
        await page.setViewportSize({ width, height: 812 });
        await page.locator('#tabLogin').tap();
        const login = await page.evaluate(visibleState);
        await page.locator('#tabTrack').tap();
        const track = await page.evaluate(visibleState);
        result.responsive.push({ width, login, track });
      }
      await page.setViewportSize({ width: 375, height: 812 });
      // The legacy /track link must land on the portal's tracking tab with the id kept.
      let legacyUrl = `${site}/track?id=GC-2026-SMOKE000&mobile-smoke=20261215`;
      if (new URL(site).protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(site).hostname)) {
        // WebKit redirect destinations bypass routing and retain HTTPS upgrades.
        // Assert the real redirect before navigating its destination locally;
        // production HTTPS continues to traverse it in the browser unchanged.
        const redirect = await context.request.get(legacyUrl, { maxRedirects: 0 });
        const location = redirect.headers().location || '';
        result.localLegacyRedirect = redirect.status() === 301 && location.startsWith('/?id=GC-2026-SMOKE000');
        if (!result.localLegacyRedirect) throw new Error('Local legacy /track did not return its canonical 301');
        legacyUrl = new URL(location, site).href;
      }
      await page.goto(legacyUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForFunction(() => document.getElementById('trackId')?.value === 'GC-2026-SMOKE000', undefined, { timeout: 15000 });
      result.trackLink = { url: page.url().replace(siteOrigin, ''), ...(await page.evaluate(visibleState)) };
    } catch (error) {
      result.navigationError = String(error?.message || error).slice(0, 800);
    }
    release();

    const login = result.login || {};
    const trackTab = result.trackTab || {};
    const trackLink = result.trackLink || {};
    const checks = {
      rtlKurdish: login.language === 'ckb' && login.direction === 'rtl',
      seoMeta: login.canonical === CANONICAL && login.ogImage === `${CANONICAL}og-image.jpg`,
      stylesLoaded: login.portalStyles === true,
      loginFirst: login.authVisible && login.loginVisible && !login.trackVisible && login.selectedTab === 'login',
      publicLandmarkHeading: result.landmark === true && result.trackLandmark === true,
      initialRovingTabindex: login.tabs?.length === 2 && login.tabs.every((tab) => tab.tabIndex === (tab.selected === 'true' ? 0 : -1)),
      rtlArrowLeft: roving(result.arrowLeft, 'track', 'tabTrack') && roving(result.arrowWrap, 'login', 'tabLogin'),
      homeEnd: roving(result.home, 'login', 'tabLogin') && roving(result.end, 'track', 'tabTrack'),
      nextTabInputs: roving(result.trackNextTab, 'track', 'trackId') && roving(result.loginNextTab, 'login', 'loginId'),
      trackTabWorks: trackTab.trackVisible && !trackTab.loginVisible && trackTab.selectedTab === 'track',
      distinctTrackingLead: Boolean(login.lead && trackTab.lead && login.lead !== trackTab.lead) && trackTab.lead === 'بە ژمارەی بەدواداچوون، دوایین دۆخی بارەکەت ببینە.',
      passwordTouchAndOppositePadding: passwordLayout(login),
      passwordPressedToggle: login.passwordControl?.pressed === 'false' && login.passwordControl.type === 'password'
        && result.passwordShown?.pressed === 'true' && result.passwordShown.type === 'text'
        && result.passwordHidden?.pressed === 'false' && result.passwordHidden.type === 'password'
        && result.passwordShown.controls === 'loginPassword' && Boolean(result.passwordShown.label),
      emptyLoginFocus: result.emptyLogin?.focused === 'loginId' && result.emptyLogin.idInvalid === 'true' && result.emptyLogin.passwordInvalid === 'true' && Boolean(result.emptyLogin.message) && result.missingPasswordFocus === 'loginPassword',
      emptyTrackFocus: result.emptyTrack?.focused === 'trackId' && result.emptyTrack.invalid === 'true' && Boolean(result.emptyTrack.message) && result.requestsAfterEmptyForms === 0 && result.trackInvalidCleared === true,
      liveTrackingFeedback: result.emptyTrack?.role === 'status' && result.emptyTrack.live === 'polite',
      notFoundFeedback: synthetic === 1 && result.notFound?.enabled && result.notFound.busy === null && result.notFound.empty && result.notFound.message.includes('ژمارەکە لە پسوولە'),
      slowTrackingFeedback: result.slowLoading === true && result.slowIntercepted === true && result.slow?.enabled && result.slow.busy === null && result.slow.empty && result.slow.message.includes('دووبارە هەوڵ بدەوە'),
      responsiveLayouts: result.responsive?.length === widths.length && result.responsive.every(({ login: l, track: t }) => l.loginVisible && t.trackVisible && l.overflow <= 1 && t.overflow <= 1 && l.tabHeights.every((h) => h >= 44) && t.tabHeights.every((h) => h >= 44) && passwordLayout(l)),
      legacyTrackLink: trackLink.trackVisible && trackLink.trackValue === 'GC-2026-SMOKE000' && trackLink.url.startsWith('/?id=GC-2026-SMOKE000'),
      touchTargets: (login.tabHeights || []).length === 2 && login.tabHeights.every((h) => h >= 44),
      noIosZoom: (login.inputFonts || []).length === 3 && login.inputFonts.every((px) => px >= 16),
      skipLink: login.skipLink === true,
      noOverflow: [login, trackTab, trackLink].every((s) => (s.overflow ?? 99) <= 1),
      noUnexpectedBackendRequests: unexpectedBackendRequests.length === 0,
      clean: !result.navigationError && pageErrors.length === 0 && assetErrors.length === 0 && foreignRequests.length === 0,
    };
    const ok = Object.values(checks).every(Boolean);
    console.log(JSON.stringify({ ...result, ok, checks, supabaseRequestsHeld: held, syntheticTrackingResponses: synthetic, unexpectedBackendRequests, pageErrors, assetErrors, foreignRequests }, null, 2));
    if (!ok) {
      failures.push(engine.name);
      try { await page.screenshot({ path: `portal-mobile-failure-${engine.name}.png`, fullPage: true }); } catch {}
    }
    await context.close();
  } finally {
    await browser.close();
  }
}

if (failures.length) {
  console.error('Customer Portal mobile smoke failed in: ' + failures.join(', '));
  process.exit(1);
}
console.log(`PASS Customer Portal public accessibility, synthetic tracking feedback and legacy /track at 375px; layout at ${widths.join('/')}px (${engines.map((e) => e.name).join(', ')}).`);
await import('./customer-session-switch.mjs');
