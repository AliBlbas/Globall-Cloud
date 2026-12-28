// Exercise browser history with real app code and synthetic identities only.
// Seed once: re-injecting a session on every navigation would mask a logout.
import assert from 'node:assert/strict';
import { launchStaffBrowser, onlySiteGet, setSiteLanguage } from './harness/staff-page.mjs';
import { installMocks, sessionFor } from './harness/mock-supabase.mjs';

const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const staffKey = 'gc-staff-os-auth-v5-ahslifnthiwfkmaswjno';
const customerKey = 'sb-ahslifnthiwfkmaswjno-auth-token';
const browser = await launchStaffBrowser();
const logoutCount = seen => seen.filter(req => req.startsWith('POST /auth/v1/logout')).length;
const stored = (page, key) => page.evaluate(k => !!localStorage.getItem(k), key);
const tab = (page, name) => page.locator('#view[data-gc-view="' + name + '"]').waitFor();
const portal = (page, name) => page.locator('#appView:visible [data-view="' + name + '"]:visible').waitFor();

async function checkLoadNavigation(page) {
  await page.waitForFunction(() => window.__gcStaffEnhancementsLoaded === true);
  await page.locator('#view [data-place=erbil]').waitFor();
  assert.equal(await page.locator('#view [data-place]').count(),4);
  assert.equal(await page.locator('[data-old-shipments],.ws-photo-source,a[href*="/staff-photos/credits"]').count(),0);
  assert.equal(await page.locator('[data-cargo-cmd-nav],[data-tab="cargo-workspace"],.gc-cargo-page').count(),0);
  assert.equal(await page.locator('script[src*="gc-cargo-control-v1"],link[href*="gc-cargo-control-v1"]').count(),0);
}

async function run(role, width, scenario, initialPath = '/') {
  const context = await browser.newContext({
    baseURL, viewport:{width,height:844}, isMobile:width < 700, hasTouch:true,
    reducedMotion:'reduce', serviceWorkers:'block', timezoneId:'Asia/Baghdad',
  });
  try {
    await context.route('**/*', onlySiteGet(baseURL));
    await context.routeWebSocket('**/*', () => {});
    const page = await context.newPage();
    page.setDefaultTimeout(13000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const seen = await installMocks(page, { role });
    await page.route('**/api/ready*', r => r.fulfill({json:{status:'ready',ok:true}}));
    await page.goto(initialPath);
    await page.locator('#authView:visible').waitFor();
    if (role === 'staff') {
      await page.evaluate(([k,s]) => localStorage.setItem(k,JSON.stringify(s)), [staffKey,sessionFor(role)]);
    }
    await scenario(page, seen);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

// A DOM event can check cancellation but cannot simulate the iOS system gesture.
// Exercise actual Back and Forward separately via Playwright.
async function edge(page, selector, protectedPage) {
  const result = await page.locator(selector).evaluate(root => {
    const start = (el, x, count=1, point=el) => {
      const event = new Event('touchstart',{cancelable:true,bubbles:true});
      const clientY = point.getBoundingClientRect().top + 8;
      Object.defineProperty(event,'touches',{value:Array(count).fill({clientX:x,clientY})});
      el.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;top:20px;left:0;width:140px;direction:ltr;z-index:2147483647';
    probe.innerHTML = '<div style="height:32px"></div><div style="overflow-x:auto"><div style="width:400px;height:30px"></div></div>' +
      '<button style="display:block;width:100%">Test</button><input style="display:block;width:100%">';
    document.body.append(probe);
    const [gutter,rail,button,input] = probe.children;
    const checks = [start(root,6,1,gutter),start(root,78,1,gutter),start(root,5,2,gutter),
      start(rail.firstChild,5),start(button,5),start(input,5),start(button,5,1,gutter)];
    probe.remove();
    return checks;
  });
  assert.deepEqual(result, [protectedPage,false,false,false,false,false,protectedPage]);
}

async function blockVerification(page, responses) {
  let attempts = 0;
  await page.route('**/functions/v1/staff-auth-verify*', route => {
    if (route.request().method() === 'OPTIONS') return route.fallback();
    const status = responses[attempts++];
    if (!status) return route.fallback();
    if (status === 'network') return route.abort('failed');
    return route.fulfill({
      status: status === 'mfa' ? 403 : status,
      json: status === 'mfa' ? {code:'mfa_required'} : {},
      headers:{'access-control-allow-origin':'*'},
    });
  });
  return () => attempts;
}

// A mark on the window lasts as long as its document: after a reload it is gone. performance.timeOrigin
// cannot tell the two apart, because in WebKit it may move by 1 ms while the same page stays open.
const markDocument = page => page.evaluate(() => { window.gcSameDocument = true; });
const isSameDocument = page => page.evaluate(() => window.gcSameDocument === true);

// Headless engines do not consistently use the back/forward cache. Drive
// both persisted events as well as exercising real history traversal.
async function resumeFrozenPage(page) {
  await markDocument(page);
  const hidden = await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
    return document.documentElement.style.display === 'none';
  });
  assert.equal(hidden,true);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
  await page.waitForFunction(() => !document.documentElement.style.display);
  assert.equal(await isSameDocument(page),true);
}

try {
  await run('staff',390,async (page, seen) => {
    await edge(page,'#authView',false);
    await page.locator('a[href="/staff"]').first().tap();
    await tab(page,'overview');
    await page.locator('[data-ws-space=follow]').click();
    await page.locator('.gc-dashboard-quick button').first().waitFor();
    assert.equal(await page.locator('.gc-dashboard-quick [data-individual],.ws-individual,.ws-photo-source').count(),0);
    await edge(page,'#view',true);
    const steps = () => page.evaluate(() => history.length);
    const before = await steps();
    for (const name of ['shipments','warehouses']) {
      await page.locator('#gcStaffMobileDock [data-mobile-tab="' + name + '"]').tap();
      await tab(page,name);
      assert.equal(new URL(page.url()).hash,'#' + name);
    }
    await page.evaluate(() => window.gcStaffLoadTab('warehouses',true));
    assert.equal(await steps(),before+2);
    await page.goBack();
    await tab(page,'shipments');
    await page.goBack();
    await tab(page,'overview');
    await page.goForward();
    await tab(page,'shipments');
    await checkLoadNavigation(page);
    assert.equal(await steps(),before+2);
    assert.equal(await stored(page,staffKey),true);
    assert.equal(logoutCount(seen),0);
    await page.reload();
    await tab(page,'shipments');
    await page.locator('#gcStaffMobileMenuButton').tap();
    await page.locator('.gc-staff-mobile-user button').tap();
    await page.locator('#loginEmail').waitFor();
    assert.equal(logoutCount(seen),1);
    assert.equal(await stored(page,staffKey),false);
    await page.goBack();
    await page.locator('#loginEmail').waitFor();
    assert.equal(await page.locator('#view').count(),0);
  });
  console.log('Staff mobile history, refresh, edge gestures and deliberate logout passed');

  // The main staff script loads async and the shared navigation file is deferred. Chromium can
  // verify sign-in while the file is still on its way. WebKit does not start async scripts until
  // the pending deferred ones have run. Both protections must switch on in either order.
  await run('staff',390,async (page, seen) => {
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await page.route('**/app/account-navigation.js*', async route => { await held; await route.fallback(); });
    await page.goto('/staff', { waitUntil:'commit' });
    const first = await page.waitForFunction(() => {
      if (window.gcStaffIdentity?.id && document.getElementById('logoutBtn')) return 'sign-in';
      return !window.__gcStaffEntryLoaderV1 && performance.now() > 5000 && 'file';
    },null,{polling:100});
    if (process.env.GC_BROWSER_ENGINE !== 'webkit') assert.equal(await first.jsonValue(),'sign-in');
    assert.equal(await page.evaluate(() => typeof window.gcAccountNavigation),'undefined');
    release();
    await page.waitForLoadState('domcontentloaded');
    await tab(page,'overview');
    await edge(page,'#view',true);
    const checks = () => seen.filter(req => req.startsWith('GET /functions/v1/staff-auth-verify')).length;
    const before = checks();
    await resumeFrozenPage(page);
    assert.equal(checks(),before+1);
  });
  console.log('Staff edge guard and frozen page check also work when their file arrives after sign-in');

  await run('staff',375,async (page, seen) => {
    // Leaving the document and returning must go through the usual checks.
    // Simulate a session ending elsewhere while the console is off screen.
    await page.goto('/staff#shipments');
    await tab(page,'shipments');
    const checks = () => seen.filter(req => req.startsWith('GET /functions/v1/staff-auth-verify')).length;
    const before = checks();
    await resumeFrozenPage(page);
    assert.equal(checks(),before+1);
    await page.goto('/');
    await page.locator('#authView:visible').waitFor();
    await page.goBack();
    await tab(page,'shipments');
    assert.equal(logoutCount(seen),0);
    await page.goto('/');
    await page.locator('#authView:visible').waitFor();
    await page.evaluate(k => localStorage.removeItem(k),staffKey);
    await page.goBack();
    await page.locator('#loginEmail').waitFor();
    assert.equal(await page.locator('#view').count(),0);
  });

  await run('staff',1280,async (page, seen) => {
    const attempts = await blockVerification(page,[503]);
    await page.goto('/staff?tab=wh-erbil&staff_login=success');
    await tab(page,'wh-erbil');
    assert.equal(attempts(),2);
    await page.locator('.gc-side [data-tab="shipments"]').first().click();
    await tab(page,'shipments');
    await checkLoadNavigation(page);
    assert.equal(new URL(page.url()).searchParams.get('staff_login'),'success');
    await page.goBack();
    await tab(page,'wh-erbil');
    assert.equal(attempts(),2);
    assert.equal(logoutCount(seen),0);
  });
  await run('staff',320,async (page, seen) => {
    const attempts = await blockVerification(page,['network',503]);
    await page.goto('/staff?tab=shipments');
    const retry = page.locator('#retryStaffSession');
    await retry.waitFor();
    assert.equal(await page.isVisible('#loginPassword'),false);
    assert.ok((await retry.boundingBox()).height >= 44);
    assert.equal(attempts(),2);
    assert.equal(await page.locator('#view').count(),0);
    assert.equal(await stored(page,staffKey),true);
    assert.equal(logoutCount(seen),0);
    await setSiteLanguage(page,'ar');
    await page.locator('#retryStaffSession',{hasText:'إعادة المحاولة'}).waitFor();
    await setSiteLanguage(page,'en');
    await page.locator('#retryStaffSession',{hasText:'Retry'}).waitFor();
    await markDocument(page);
    await retry.tap();
    await tab(page,'shipments');
    assert.equal(await isSameDocument(page),true);
    assert.equal(attempts(),3);
  });
  for (const status of [401,403,'mfa',429]) {
    await run('staff',390,async (page, seen) => {
      const attempts = await blockVerification(page,[status]);
      await page.goto('/staff?tab=customers');
      if (status === 'mfa') await page.locator('#mfaCode').waitFor();
      else if (status === 429) {
        await page.locator('#retryStaffSession').waitFor();
        await page.locator('#useStaffLogin').tap();
        await page.locator('#loginEmail:visible').waitFor();
      }
      else await page.waitForFunction(k => !localStorage.getItem(k),staffKey);
      assert.equal(attempts(),1);
      assert.equal(await page.locator('#view').count(),0);
      assert.equal(logoutCount(seen),status === 401 || status === 403 ? 1 : 0);
    });
  }
  console.log('Staff deep links, network recovery, translations, denial, rate limits and MFA passed');

  for (const path of ['/#track','/?track=PARCEL123#track','/?id=PARCEL123','/?tracking=PARCEL123']) {
    await run('customer',390,async (page, seen) => {
      // The shell appears before the profile and its arrival data. Finish
      // that read before navigating away, including in WebKit's network layer.
      const openAccount = async action => {
        const [arrivals] = await Promise.all([
          page.waitForResponse(r => r.url().endsWith('/functions/v1/business-controls') &&
            r.request().method() === 'POST' && r.request().postDataJSON()?.action === 'arrivals'),
          action(),
        ]);
        assert.equal(arrivals.ok(),true);
        await arrivals.finished();
        await portal(page,'overview');
        assert.equal(await page.locator('#sideCode').getAttribute('data-copy'),'GC-1005');
      };
      await page.locator('#trackForm:visible').waitFor();
      await page.locator('#tabLogin').tap();
      await page.fill('#loginId','GC-1005');
      await page.fill('#loginPassword','synthetic-test-only');
      await openAccount(() => page.locator('#loginSubmit').tap());
      assert.equal(page.url(),baseURL + '/#overview');
      await openAccount(() => page.reload());
      assert.equal(await stored(page,customerKey),true);
      if (path !== '/#track') return;
      await resumeFrozenPage(page);
      await edge(page,'#appView',true);
      await page.locator('[data-nav="shipments"]:visible').last().tap();
      await portal(page,'shipments');
      await page.goBack();
      await portal(page,'overview');
      await page.goForward();
      await portal(page,'shipments');
      assert.equal(logoutCount(seen),0);
      await page.locator('[data-open-sidebar]:visible').last().tap();
      await page.locator('#sidebar [data-logout]').tap();
      await page.locator('#authView:visible').waitFor();
      assert.equal(logoutCount(seen),1);
      assert.equal(await stored(page,customerKey),false);
      await page.goBack();
      await page.locator('#authView:visible').waitFor();
      assert.equal(await page.isVisible('#appView'),false);
    },path);
  }
  console.log('Customer tracking links, sign-in, reload, history and deliberate logout passed');
} finally {
  await browser.close();
}
