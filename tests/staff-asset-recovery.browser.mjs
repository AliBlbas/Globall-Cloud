// A temporary failure to download a Staff asset must not retry data requests or execute a bundle twice.
import assert from 'node:assert/strict';
import { assetOrigin, launchStaffBrowser, onlySiteGet, staffPage } from './harness/staff-page.mjs';

const browser = await launchStaffBrowser();
const entry = '/staff-os-entry-loader-20261124.js';
const sdk = '/vendor/supabase-2.120.0.js';
const controller = '/staff-os-v5-20261017.js';
// The build may load this stylesheet inside a bundle (scripts/css-bundles.mjs);
// the failure is then simulated on the bundle that carries it.
const polish = '/gc-staff-console-polish-20261216.css';
const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const servedStaff = await (await fetch(new URL('/staff-os-v5.html', assetOrigin(baseURL)))).text();
const css = [...servedStaff.matchAll(/href="(\/bundles\/[^"?]+)\?v=[^"]*" data-gc-css-bundle="([^"]+)"/g)]
  .find(([, , members]) => members.split(' ').includes(polish))?.[1] || polish;
assert.ok(servedStaff.includes(`href="${css}?v=`), `the Staff page loads ${css}`);
const desk = '/app/staff-workspace.js';
const deskCSS = '/app/staff-workspace.css';
// The build may split the messages into one file per language (scripts/locale-split.mjs);
// with no language chosen, the page then loads the Sorani file.
const messages = servedStaff.match(/data-gc-messages-ckb="(\/app\/[^"?]+)\?v=/)?.[1] || '/app/messages-staff.js';
assert.ok(servedStaff.includes(`"${messages}?v=`), `the Staff page loads ${messages}`);
const toolset = '/bundles/staff-tools.js';
assert.ok(servedStaff.includes('src="'+toolset+'?v='),'all deferred tools share one download');
const optional = '/staff-os-data-health-panel.js';
const permanent = '/gc-staff-admin-warehouse-finance-20260929.js';
try {
  const requests = new Map();
  const { page, context, errors, seen } = await staffPage(browser, {
    tab: 'pricing',
    beforeNavigate: async p => {
      await p.route(url => url.origin === baseURL && [entry, sdk, controller, css, messages, optional, permanent, desk, deskCSS, toolset].includes(url.pathname),
        async route => {
          const url = new URL(route.request().url());
          const attempts = requests.get(url.pathname) || [];
          attempts.push(url.searchParams);
          requests.set(url.pathname, attempts);
          if (attempts.length === 1 && url.pathname === sdk) {
            // A transport success with unexpected bytes must not execute.
            await route.fulfill({ status: 200, contentType: 'application/javascript',
              body: 'window.corruptFixtureLoaded = true' });
          } else if (attempts.length === 1 || url.pathname === permanent) {
            await route.fulfill({ status: 503, contentType: 'text/plain', body: 'Temporary outage' });
          } else await route.fallback();
        });
    }
  });
  await page.locator('#pricingWorkspace').waitFor();
  assert.equal(await page.evaluate(() => window.corruptFixtureLoaded), undefined);
  assert.match(await page.locator('script[src*="supabase-"]').getAttribute('integrity'), /^sha384-/);
  const failures = await page.evaluate(() => window.__gcStaffEnhancementFailures);
  assert.deepEqual(failures.map(f => [new URL(f.src, page.url()).pathname, f.state]), [[permanent, 'failed']]);
  await page.waitForFunction(() => window.GCLocale?.hasMessages);
  await page.locator('[data-site-lang]:visible').selectOption('en');
  // English may load its own file first (scripts/locale-split.mjs).
  await page.waitForFunction(() => window.GCLocale.lang === 'en');
  assert.doesNotMatch(await page.innerText('#pageTitle'), /[ء-ۓ]/);
  await page.waitForFunction(() => window.GCTools?.mount && window.GCProof?.encode);
  assert.equal(await page.locator('script[src*="/bundles/staff-tools.js?"]').count(),2);
  assert.equal(await page.locator('[data-tools-offline]').count(),0);
  for (const path of [entry,sdk,controller,css,messages,optional,permanent,desk,deskCSS,toolset]) {
    const attempts = requests.get(path);
    assert.equal(attempts?.length, 2, 'Only one recovery request for ' + path);
    assert.equal(attempts[0].get('v'), attempts[1].get('v'));
    assert.equal(attempts[1].get('gc_asset_retry'), '1');
  }
  assert.equal(await page.locator('#app .gc-shell').count(), 1);
  assert.equal(seen.filter(s => s.includes('/staff-auth-verify')).length, 1, 'Single staff identity check');
  await page.locator('.ws-search').waitFor();
  assert.equal(await page.locator('.ws-search').count(),1);
  assert.equal(await page.locator('#pricingWorkspace').evaluate(el => getComputedStyle(el).display), 'grid');
  assert.equal(seen.filter(s => s.startsWith('GET ') && s.includes('kind=pricing')).length, 1);
  assert.deepEqual(seen.filter(s => /^(POST|DELETE|PUT|PATCH) /.test(s)), []);
  assert.deepEqual(errors, []);
  await context.close();
  console.log('One retry per failed static dependency, one boot, no repeated data requests and persistent errors remain visible.');

  // A slow successful entry must run exactly once. Two failures must show
  // the independent retry control instead of waiting for the boot timeout.
  for (const slow of [true,false]) {
    const isolated = await browser.newContext({baseURL,viewport:{width:375,height:812},serviceWorkers:'block'});
    await isolated.route('**/*', onlySiteGet(baseURL));
    await isolated.routeWebSocket('**/*',()=>{});
    const login = await isolated.newPage();
    const attempts = [], pageErrors = [];
    login.on('pageerror', error=>pageErrors.push(error.message));
    let release;
    const hold=new Promise(resolve=>{ release=resolve; });
    await login.route(url => url.origin===baseURL && url.pathname===entry, async route => {
      attempts.push(new URL(route.request().url()).searchParams.get('gc_asset_retry'));
      if (!slow) return route.fulfill({status:500,contentType:'text/plain',body:''});
      await hold;
      return route.fallback();
    });
    try {
      await login.goto('/staff-os-v5.html',{waitUntil:'domcontentloaded'});
      release();
      await login.waitForLoadState('load');
      await login.locator(slow ? '#loginPassword' : '#gcBootRetry').waitFor({timeout:12000});
      assert.deepEqual(attempts,slow ? [null] : [null,'1']);
      assert.equal(await login.locator('#loginEmail').count(),slow ? 1 : 0);
      assert.deepEqual(pageErrors,[]);
    } finally {
      release();
      await isolated.close();
    }
  }
  console.log('Slow login boots once and a failed retry presents recovery without an automatic reload loop.');

  // A permanent tools outage must not take down the base console. Show
  // an explanation, with no duplicate login and no forced refresh.
  {
    let attempts=0;
    const fallback=await staffPage(browser,{tab:'overview',beforeNavigate:async p=>{
      await p.route(url=>url.origin===baseURL&&url.pathname===toolset,async route=>{
        attempts++;
        await route.fulfill({status:500,contentType:'text/plain',body:''});
      });
    }});
    const f=fallback.page;
    await f.locator('#view .tower-hero h1').waitFor();
    const warning=f.locator('[data-tools-offline]');
    await warning.waitFor();
    await f.locator('[data-site-lang]:visible').selectOption('en');
    await warning.filter({hasText:'Some staff tools did not load'}).waitFor();
    assert.equal(await f.evaluate(()=>window.gcStaffLoadTab('shipments')),true);
    await f.locator('[data-place=dubai]').waitFor();
    assert.equal(await warning.count(),1);
    assert.equal(attempts,2);
    assert.equal(fallback.seen.filter(x=>x.includes('/staff-auth-verify')).length,1);
    assert.deepEqual(fallback.errors,[]);
    assert.deepEqual(fallback.seen.filter(x=>/^(POST|DELETE|PUT|PATCH) /.test(x)),[]);
    await fallback.context.close();
  }
  // A prolonged workspace outage must leave the original controller usable.
  for (const asset of [desk,deskCSS]) {
    let attempts = 0;
    const fallback = await staffPage(browser, {
      tab:'overview',
      beforeNavigate: async p => {
        await p.route(url => url.pathname === asset, async route => {
          attempts++;
          await route.fulfill({status:503,contentType:'text/plain',body:'Simulated outage'});
        });
      },
    });
    const f = fallback.page;
    await f.locator('#view .tower-hero h1').waitFor();
    assert.equal(attempts,2,asset);
    assert.equal(await f.locator('.ws-search,.ws-board,body.ws-staff').count(),0);
    assert.equal(await f.locator('#app .gc-shell').count(),1);
    assert.equal(await f.evaluate(()=>window.gcStaffLoadTab('shipments')),true);
    await f.locator('[data-place=dubai]').waitFor();
    assert.deepEqual(fallback.errors,[]);
    assert.deepEqual(fallback.seen.filter(s=>/^(POST|DELETE|PUT|PATCH) /.test(s)),[]);
    await fallback.context.close();
  }
  console.log('Existing staff navigation remains usable after both attempts to load workspace CSS or JS fail.');

  // The photographs carry no operational state. Even a full image outage
  // must leave the actual controls and branch information intact.
  const blocked=new Set();
  const offline=await staffPage(browser,{
    tab:'overview', width:375, beforeNavigate:async p=>{
      await p.route('**/app/staff-photos/*.webp*',async route=>{
        blocked.add(new URL(route.request().url()).pathname);
        await route.fulfill({status:503,contentType:'text/plain',body:'Image unavailable'});
      });
    }
  });
  const mobile=offline.page;
  await mobile.locator('.ws-welcome h1').waitFor();
  await mobile.locator('.ws-stat').first().waitFor();
  assert.equal(await mobile.locator('.ws-stat').count(),4);
  await mobile.locator('.ws-start [data-ws-go=shipments]').click();
  await mobile.locator('.ws-hub [data-place=china] .ws-branch-tally bdi').waitFor();
  assert.equal(await mobile.locator('.ws-hub [data-place] strong').count(),4);
  await mobile.locator('.ws-hub [data-place=china]').click();
  await mobile.locator('.gl-region-card').waitFor();
  assert.equal(blocked.size,5);
  assert.deepEqual(offline.errors,[]);
  assert.deepEqual(offline.seen.filter(s=>/^(POST|DELETE|PUT|PATCH) /.test(s)),[]);
  await offline.context.close();
  console.log('Dashboard and branch selection work with all five photographs unavailable.');
} finally {
  await browser.close();
}
