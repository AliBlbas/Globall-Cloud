// Signed-in mock snapshots only. No production requests or real identifiers.
import assert from 'node:assert/strict';
import {launchStaffBrowser, onlySiteGet, setSiteLanguage} from './harness/staff-page.mjs';
import {customerPayload, seedSession, installMocks} from './harness/mock-supabase.mjs';
const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const browser = await launchStaffBrowser();
try {
  const context = await browser.newContext({baseURL, viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'});
  await context.route('**/*',onlySiteGet(baseURL));
  await context.routeWebSocket('**/*',()=>{});
  await seedSession(context,'customer');
  const page=await context.newPage();
  page.setDefaultTimeout(10000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  let data=customerPayload(), gets=0;
  const seen=await installMocks(page,{role:'customer',overrides:{
    'fn:customer-self':()=>{gets++;return data;}
  }});
  const view=async hash=>{
    await page.evaluate(h=>{location.hash=h;},hash);
  };
  const drawer=page.locator('#drawer');
  const heading=page.locator('#drawerTitle');
  const rows=page.locator('#drawerBody [data-cargo-line]');
  const close=async()=>{await page.locator('#drawer button[data-close-drawer]').tap();await drawer.waitFor({state:'hidden'});};
  await page.goto('/#load/L53');
  await drawer.waitFor({state:'visible'});
  assert.match(await heading.innerText(),/53/);
  assert.deepEqual((await rows.evaluateAll(ns=>ns.map(n=>n.dataset.cargoLine))).sort(),['cl2','cl3']);
  assert.equal(await page.locator('#drawerBody [data-cargo-line="cl1"]').count(),0);
  await close();
  await page.waitForURL('**/#cargo');
  assert.equal(await page.locator('.view[data-view=cargo]').isVisible(),true);
  const link=page.locator('#cargoList a[href="#load/L53"]').first();
  await link.tap();
  await drawer.waitFor({state:'visible'});
  await page.waitForURL('**/#load/L53');
  await close();
  assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('href')),'#load/L53');
  await view('shipment/'+data.shipments[0].id);
  await drawer.waitFor({state:'visible'});
  assert.match(await heading.innerText(),/GC-2026-4F7A21C9/);
  await close();await page.waitForURL('**/#shipments');
  await view('receipt/r1');
  await drawer.waitFor({state:'visible'});
  assert.match(await heading.innerText(),/YW-2612-07/);
  assert.equal(await page.locator('#drawerBody [data-receipt=r1]').count(),1);
  await close();await page.waitForURL('**/#warehouse');
  // Legacy routes and bad percent encodings never crash or produce private data.
  for(const [hash,expected] of [['shipmentsSection','shipments'],['payments','finance'],['records','documents'],['constructor','overview'],['%E0%A4%A','overview']]){
    await view(hash);
    await page.locator('.view[data-view='+expected+']:visible').waitFor();
  }
  for(const [hash,expected] of [['load/not-owned','cargo'],['shipment/missing','shipments'],['receipt/%E0%A4%A','warehouse']]){
    await view(hash);
    await page.waitForURL('**/#'+expected);
    assert.equal(await drawer.isVisible(),false);
    assert.equal(await page.locator('#drawerBody').innerText(),'');
  }
  // Reloading a detail route works with a fresh owner snapshot; if the load line
  // disappeared from a later verified snapshot, it must disappear from the drawer.
  await view('load/L53');
  await drawer.waitFor({state:'visible'});
  await page.reload();
  await drawer.waitFor({state:'visible'});
  await setSiteLanguage(page,'en');
  assert.equal(await rows.count(),2);
  data={...data,cargo_lines:data.cargo_lines.filter(l=>l.id!=='cl3')};
  await page.setViewportSize({width:1100,height:844});
  // Refresh via supported focus/visibility event without interacting with inert background.
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(()=>document.querySelectorAll('#drawerBody [data-cargo-line]').length===1);
  assert.equal(await rows.first().getAttribute('data-cargo-line'),'cl2');
  // Direct navigation never fetches an arbitrary id from the URL.
  assert.equal(seen.some(x=>/not-owned|missing|public-track/.test(x)),false);
  assert.equal(seen.some(x=>x.startsWith('POST /functions/v1/customer-self')),false);
  assert.deepEqual(errors,[]);
  console.log('PASS direct owned load/shipment/receipt, touch return focus, legacy hashes, denied ids, refresh owner scope, no customer writes');
  await context.close();
  const guest=await browser.newContext({baseURL,viewport:{width:390,height:844},serviceWorkers:'block'});
  await guest.route('**/*',onlySiteGet(baseURL));
  await guest.routeWebSocket('**/*',()=>{});
  const g=await guest.newPage();
  const guestSeen=await installMocks(g,{role:'anon'});
  await g.goto('/#load/L53');
  await g.locator('#authView:visible').waitFor();
  assert.equal(await g.locator('#drawer').isVisible(),false);
  assert.equal(await g.locator('#drawerBody').innerText(),'');
  assert.equal(guestSeen.some(x=>x.includes('customer-self')||x.includes('public-track')),false);
  console.log('PASS unauthenticated deep link waits for login without requesting private data');
  await guest.close();
} finally { await browser.close(); }
