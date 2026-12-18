// A temporary failure to download a Staff asset must not retry data requests or execute a bundle twice.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';

const browser = await launchStaffBrowser();
const sdk = '/vendor/supabase-2.120.0.js';
const controller = '/staff-os-v5-20261017.js';
const css = '/gc-staff-console-polish-20261216.css';
const desk = '/app/staff-workspace.js';
const deskCSS = '/app/staff-workspace.css';
const messages = '/app/messages-staff.js';
const optional = '/staff-os-data-health-panel.js';
const permanent = '/gc-staff-admin-warehouse-finance-20260929.js';
try {
  const requests = new Map();
  const { page, context, errors, seen } = await staffPage(browser, {
    tab: 'pricing',
    beforeNavigate: async p => {
      const origin = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
      await p.route(url => url.origin === origin && [sdk, controller, css, messages, optional, permanent, desk, deskCSS].includes(url.pathname),
        async route => {
          const url = new URL(route.request().url());
          const attempts = requests.get(url.pathname) || [];
          attempts.push(url.searchParams);
          requests.set(url.pathname, attempts);
          if (attempts.length === 1 || url.pathname === permanent) {
            await route.fulfill({ status: 503, contentType: 'text/plain', body: 'Temporary outage' });
          } else await route.fallback();
        });
    }
  });
  await page.locator('#pricingWorkspace').waitFor();
  const failures = await page.evaluate(() => window.__gcStaffEnhancementFailures);
  assert.deepEqual(failures.map(f => [new URL(f.src, page.url()).pathname, f.state]), [[permanent, 'failed']]);
  await page.waitForFunction(() => window.GCLocale?.hasMessages);
  await page.locator('[data-site-lang]:visible').selectOption('en');
  assert.doesNotMatch(await page.innerText('#pageTitle'), /[ء-ۓ]/);
  for (const path of [sdk,controller,css,messages,optional,permanent,desk,deskCSS]) {
    const attempts = requests.get(path);
    assert.equal(attempts?.length, 2, 'Only one recovery request for ' + path);
    assert.equal(attempts[0].get('v'), attempts[1].get('v'));
    assert.equal(attempts[1].get('gc_asset_retry'), '1');
  }
  assert.equal(await page.locator('#app .gc-shell').count(), 1);
  await page.locator('.ws-search').waitFor();
  assert.equal(await page.locator('.ws-search').count(),1);
  assert.equal(await page.locator('#pricingWorkspace').evaluate(el => getComputedStyle(el).display), 'grid');
  assert.equal(seen.filter(s => s.startsWith('GET ') && s.includes('kind=pricing')).length, 1);
  assert.deepEqual(seen.filter(s => /^(POST|DELETE|PUT|PATCH) /.test(s)), []);
  assert.deepEqual(errors, []);
  await context.close();
  console.log('One retry per failed static dependency, one boot, no repeated data requests and persistent errors remain visible.');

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
      await p.route('**/app/staff-photos/*.jpg*',async route=>{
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
