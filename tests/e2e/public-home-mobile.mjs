#!/usr/bin/env node
/*
 * Read-only Customer Portal smoke at iPhone width (375px) in Chromium and WebKit.
 * Every Supabase request is held and then aborted, so nothing reaches the backend.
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
const siteOrigin = new URL(site).origin;
const CANONICAL = 'https://globall-cloud.pages.dev/';
const allowedHosts = new Set([new URL(site).host, 'ahslifnthiwfkmaswjno.supabase.co', 'static.cloudflareinsights.com', 'cloudflareinsights.com']);
const failures = [];

const visibleState = () => {
  const visible = (el) => {
    if (!el) return false;
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    return !el.closest('[hidden]') && s.display !== 'none' && s.visibility !== 'hidden' && Number(s.opacity) > 0.05 && r.width > 0 && r.height > 0;
  };
  const fontPx = (el) => (el ? parseFloat(getComputedStyle(el).fontSize) : 0);
  const tabs = [...document.querySelectorAll('[data-auth-tab]')];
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
    lead: document.getElementById('authLead')?.textContent || '',
    activeId: document.activeElement?.id,
    selectedTab: tabs.find((tab) => tab.getAttribute('aria-selected') === 'true')?.dataset.authTab || '',
    tabHeights: tabs.map((tab) => Math.round(tab.getBoundingClientRect().height)),
    inputFonts: ['loginId', 'loginPassword', 'trackId'].map((id) => fontPx(document.getElementById(id))),
    skipLink: Boolean(document.querySelector('a.skip-link[href="#main"]')),
    overflow: Math.max(0, Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - document.documentElement.clientWidth),
  };
};

for (const engine of engines) {
  const browser = await engine.type.launch({ headless: true, args: engine.name === 'Chromium' ? ['--no-sandbox', '--disable-dev-shm-usage'] : [] });
  try {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, screen: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
    const page = await context.newPage();
    const pageErrors = [], assetErrors = [], foreignRequests = [];
    let held = 0, release;
    const gate = new Promise((done) => { release = done; });
    page.on('pageerror', (e) => pageErrors.push(String(e?.stack || e).slice(0, 700)));
    page.on('request', (r) => { try { const u = new URL(r.url()); if (/^https?:$/.test(u.protocol) && !allowedHosts.has(u.host)) foreignRequests.push(u.href); } catch {} });
    page.on('response', (r) => { try { const u = new URL(r.url()); if (u.origin === siteOrigin && r.status() >= 400 && r.request().resourceType() !== 'document') assetErrors.push({ url: u.pathname, status: r.status() }); } catch {} });
    await page.route('https://ahslifnthiwfkmaswjno.supabase.co/**', async (route) => { held++; await gate; try { await route.abort(); } catch {} });

    const result = { engine: engine.name };
    try {
      await page.goto(`${site}/?mobile-smoke=20261210`, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForFunction(() => {
        const form = document.getElementById('loginForm');
        return form && !form.closest('[hidden]') && form.getBoundingClientRect().height > 0;
      }, undefined, { timeout: 20000 });
      result.login = await page.evaluate(visibleState);

      const themeToggle = page.locator('#authView [data-theme-toggle]');
      const initialTheme = await page.locator('html').getAttribute('data-theme');
      await themeToggle.tap();
      const alternateTheme = await page.locator('html').getAttribute('data-theme');
      await themeToggle.tap();
      result.themeWorks = initialTheme !== alternateTheme && initialTheme === await page.locator('html').getAttribute('data-theme');

      await page.locator('#tabLogin').press('ArrowLeft');
      result.keyboardTrack = await page.evaluate(visibleState);
      await page.locator('#tabTrack').press('ArrowRight');
      result.keyboardLogin = await page.evaluate(visibleState);

      await page.locator('#tabTrack').tap({ timeout: 5000 });
      await page.waitForTimeout(200);
      result.trackTab = await page.evaluate(visibleState);

      // The legacy /track link must land on the portal's tracking tab with the id kept.
      await page.goto(`${site}/track?id=GC-2026-SMOKE000&mobile-smoke=20261210`, { waitUntil: 'domcontentloaded', timeout: 45000 });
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
      trackTabWorks: trackTab.trackVisible && !trackTab.loginVisible && trackTab.selectedTab === 'track',
      trackingHasOwnInstructions: Boolean(trackTab.lead && trackTab.lead !== login.lead),
      themeToggle: result.themeWorks,
      keyboardTabs: result.keyboardTrack?.activeId === 'tabTrack' && result.keyboardTrack.trackVisible
        && result.keyboardLogin?.activeId === 'tabLogin' && result.keyboardLogin.loginVisible,
      legacyTrackLink: trackLink.trackVisible && trackLink.trackValue === 'GC-2026-SMOKE000' && trackLink.url.startsWith('/?id=GC-2026-SMOKE000'),
      touchTargets: (login.tabHeights || []).length === 2 && login.tabHeights.every((h) => h >= 40),
      noIosZoom: (login.inputFonts || []).length === 3 && login.inputFonts.every((px) => px >= 16),
      skipLink: login.skipLink === true,
      noOverflow: [login, trackTab, trackLink].every((s) => (s.overflow ?? 99) <= 1),
      clean: !result.navigationError && pageErrors.length === 0 && assetErrors.length === 0 && foreignRequests.length === 0,
    };
    const ok = Object.values(checks).every(Boolean);
    console.log(JSON.stringify({ ...result, ok, checks, supabaseRequestsHeld: held, pageErrors, assetErrors, foreignRequests }, null, 2));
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
console.log(`PASS Customer Portal login, tracking tab and legacy /track link at 375px (${engines.map((e) => e.name).join(', ')}).`);
