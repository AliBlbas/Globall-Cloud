// Exercise the shipped scripts at phone width, with auth and cargo reads
// isolated from the live services.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';
import { cargoLoadsMock } from './harness/mock-supabase.mjs';

const browser = await launchStaffBrowser();
const loads = '/gc-staff-cargo-loads-20261211.js';
const sections = '/gc-cargo-sections-20261213.js';
const mobileTab = '#gcStaffMobileDock [data-mobile-tab="shipments"]';
const origin = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const unavailable = (route, status=404) => route.fulfill({status, contentType:'text/plain', body:'Unavailable'});
const listReads = seen => seen.filter(r => r.startsWith('GET ') && r.includes('cargo-loads?view=loads')).length;
async function launch(tab, respond, overrides) {
  const calls = new Map([[loads,[]],[sections,[]]]);
  const session = await staffPage(browser, {tab, width:390, overrides, beforeNavigate: p =>
    p.route(url => url.origin === origin && calls.has(url.pathname), async route => {
      const url = new URL(route.request().url());
      const requests = calls.get(url.pathname);
      requests.push(url.searchParams);
      await respond(route, url.pathname, requests.length);
    })
  });
  session.page.setDefaultTimeout(10000);
  const finish = async (expectedLoads, expectedSections) => {
    for (const [path, count] of [[loads,expectedLoads],[sections,expectedSections]]) {
      const requests = calls.get(path);
      assert.equal(requests.length, count, 'download count for '+path);
      assert.match(requests[0].get('v'), /^[a-f0-9]{16}$/);
      requests.forEach((params,i) => {
        assert.equal(params.get('v'),requests[0].get('v'));
        assert.equal(params.get('gc_asset_retry'),i ? String(i) : null);
      });
    }
    assert.equal(session.seen.filter(r=>r.includes('/staff-auth-verify')).length,1);
    assert.deepEqual(session.seen.filter(r=>/^(POST|PATCH|PUT|DELETE) /.test(r)),[]);
    assert.deepEqual(session.errors,[]);
    await session.context.close();
  };
  return {...session, finish};
}
async function checkDirectory(page) {
  await page.locator('#view [data-load-directory]').waitFor();
  await page.locator('[data-place=dubai] .ws-branch-tally bdi').waitFor();
  assert.equal(await page.locator('#view [data-place]').count(),4);
  assert.equal(await page.locator('#view [data-retry]').count(),0);
}

try {
  {
    const {page,seen,finish} = await launch('shipments', async (route,path) => {
      if (path === loads) await new Promise(resolve => setTimeout(resolve,450));
      await route.fallback();
    });
    await checkDirectory(page);
    assert.equal(listReads(seen),1);
    await finish(1,1);
    console.log('A slow healthy original is used once, without an extra download.');
  }

  {
    const {page,seen,finish} = await launch('overview', (route,path,n) =>
      path === loads && n === 1 ? unavailable(route) : route.fallback());
    await page.locator('#wsList .ws-code').first().waitFor();
    assert.equal(await page.locator('[data-ws-space=daily]').isVisible(),true);
    assert.equal(listReads(seen),1,'one shared dashboard read');
    await page.locator(mobileTab).click();
    await checkDirectory(page);
    assert.equal(listReads(seen),2,'one shared directory read');
    await page.locator('[data-place=dubai]').click();
    await page.locator('#view .gl-region-card').first().waitFor();
    await page.locator('[data-receive]').first().waitFor();
    await finish(2,1);
    console.log('Missing cargo core recovered for the summary, mobile directory and Dubai intake.');
  }

  {
    // A 200 with no exports must leave a useful retry rather than an empty tab.
    const {page,seen,finish} = await launch('shipments', (route,path,n) => {
      if (path === sections && n === 1) return unavailable(route,503);
      if (path === sections && n === 2) return route.fulfill({contentType:'application/javascript',body:'/* incomplete */'});
      return route.fallback();
    });
    await page.locator('#view [data-retry]').waitFor();
    assert.equal(listReads(seen),0);
    await page.locator('#view [data-retry]').click();
    await checkDirectory(page);
    assert.equal(listReads(seen),1);
    await finish(1,3);
    console.log('Retry re-fetched only the incomplete sections script without reloading the page.');
  }

  {
    const {page,seen,finish} = await launch('shipments', (route,path,n) =>
      n === 1 ? route.abort('failed') : route.fallback());
    await checkDirectory(page);
    assert.equal(listReads(seen),1);
    await finish(2,2);
    console.log('Both files recovered on a direct link after interrupted connections.');
  }

  {
    let offline = true;
    const {page,seen,finish} = await launch('overview', (route,path) =>
      path === loads && offline ? unavailable(route,503) : route.fallback());
    await page.locator('.ws-board [data-ws-retry]').waitFor();
    assert.equal(listReads(seen),0);
    assert.equal(await page.locator('#wsList').count(),0,'no invented data during a persistent outage');
    offline = false;
    await page.locator('[data-ws-retry]').click();
    await page.locator('#wsList .ws-code').first().waitFor();
    assert.equal(listReads(seen),1);
    await finish(3,1);
    console.log('The summary stays reachable on failure and recovers on demand.');
  }

  {
    let incomplete = true;
    const {page,seen,finish} = await launch('shipments', route=>route.fallback(), {
      'fn:cargo-loads':(url,req) => incomplete && url.searchParams.get('view')==='loads'
        ? {ok:true,loads:null} : cargoLoadsMock(url,req)
    });
    await page.locator('.ws-hub [data-directory-retry]').waitFor();
    // Let the branch cards attach after the first list response.
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    assert.equal(listReads(seen),1,'the late branch reader must not reissue a failed list read');
    assert.equal(await page.locator('#view [data-retry], .gcs-load-row').count(),0);
    await page.locator('[data-directory-q]').fill('53');
    incomplete = false;
    await page.locator('[data-directory-retry]').click();
    await checkDirectory(page);
    assert.equal(listReads(seen),2);
    assert.equal(await page.locator('[data-directory-q]').inputValue(),'53');
    assert.deepEqual(await page.locator('.gcs-load-row .gl-code').allTextContents(),['53']);
    await finish(1,1);
    console.log('An incomplete list leaves one retry, keeps the search and never re-downloads scripts.');
  }

  {
    let release;
    const held = new Promise(resolve => { release=resolve; });
    const {page,seen,finish} = await launch('overview', async (route,path,n) => {
      if (path === sections && n === 1) return unavailable(route);
      if (path === sections) await held;
      await route.fallback();
    });
    await page.locator('#wsList').waitFor();
    const request = page.waitForRequest(req=>req.url().includes(sections+'?v='));
    await page.locator(mobileTab).click();
    await request;
    await page.evaluate(()=>{
      void window.gcStaffLoadTab('shipments',true);
      void window.gcStaffLoadTab('pricing');
    });
    await page.locator('#pricingWorkspace').waitFor();
    release();
    await page.waitForFunction(()=>typeof window.gcCargoSections?.render==='function');
    assert.equal(await page.locator('#pricingWorkspace').isVisible(),true);
    assert.equal(listReads(seen),1,'a stale tab cannot fetch cargo');
    await page.locator(mobileTab).click();
    await checkDirectory(page);
    await finish(1,2);
    console.log('Overlapping attempts share the download and a late script cannot reopen an old tab.');
  }

  {
    // Only the recovery download hangs. The retry UI must remain usable,
    // and the old response must never replace the live module or its data.
    const held = Promise.withResolvers();
    const {page,seen,finish} = await launch('overview', async (route,path,n) => {
      if (path === sections && n === 1) return unavailable(route);
      if (path === sections && n === 2) await held.promise;
      await route.fallback();
    });
    await page.locator('#wsList').waitFor();
    await page.locator(mobileTab).click();
    await page.locator('#view [data-retry]').click();
    await checkDirectory(page);
    await page.evaluate(()=>{ window.firstSections = window.gcCargoSections; });
    const late = page.waitForResponse(r=>r.url().includes(sections+'?v=') && r.url().endsWith('gc_asset_retry=1'));
    held.resolve();
    await (await late).finished();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())));
    assert.equal(await page.evaluate(()=>window.firstSections === window.gcCargoSections),true);
    await checkDirectory(page);
    assert.equal(listReads(seen),2);
    await finish(1,3);
    console.log('A timed-out retry can be retried safely even if the old script arrives later.');
  }
} finally { await browser.close(); }
