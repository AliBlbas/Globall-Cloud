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
  let data=customerPayload();
  const reads=[], writes=[];
  data={...data,cargo_lines:data.cargo_lines.map(l=>l.id==='cl2'?{...l,stage:'shipped',load_status:'shipped'}:l)};
  const seen=await installMocks(page,{role:'customer',overrides:{
    'fn:customer-self':(_,request)=>{
      if (request.method()!=='POST') return data;
      const {action,data:d}=request.postDataJSON();
      if (action==='erbil_choice') {
        reads.push(d);
        return {ok:true,item:d.item,code:'53',available:true,version:'a'.repeat(64),ready:true,assigned:false,
          goods:'SHEIN',lines:1,expected:4,scanned:4,current:null,held:[]};
      }
      writes.push(action);
      return {ok:false};
    }
  }});
  const view=async hash=>{
    await page.evaluate(h=>{location.hash=h;},hash);
  };
  const drawer=page.locator('#drawer');
  const heading=page.locator('#drawerTitle');
  const rows=page.locator('#drawerBody [data-cargo-line]');
  const refresh=async()=>{
    const response=page.waitForResponse(r=>r.request().method()==='GET' && r.url().includes('/customer-self'));
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await (await response).finished();
  };
  const close=async()=>{await page.locator('#drawer button[data-close-drawer]').tap();await drawer.waitFor({state:'hidden'});};
  await page.goto('/#load/L53');
  await drawer.waitFor({state:'visible'});
  assert.match(await heading.innerText(),/53/);
  assert.deepEqual((await rows.evaluateAll(ns=>ns.map(n=>n.dataset.cargoLine))).sort(),['cl2','cl3']);
  assert.equal(await page.locator('#drawerBody [data-cargo-line="cl1"]').count(),0);
  const cl2=rows.filter({has:page.locator('strong', {hasText:'SHEIN'})});
  assert.equal(await cl2.locator('.cargo-steps li').nth(1).getAttribute('class'),'now');
  data={...data,cargo_lines:data.cargo_lines.map(l=>l.id==='cl2'?{...l,stage:'erbil',load_status:'arrived',
    cartons:{available:true,expected:4,labelled:4,in_erbil:4}}:l)};
  await refresh();
  await page.waitForFunction(()=>document.querySelector('#drawerBody [data-cargo-line="cl2"] .cargo-steps li:nth-child(3)')?.classList.contains('now'));
  assert.equal(await rows.count(),2);
  // A same-ID refresh during an explicit choice keeps the draft input and retry context.
  await page.locator('#drawerBody [data-onward=cl2]').tap();
  await page.locator('#drawer [data-gce-form]').waitFor();
  await page.locator('#drawer [value=forward]').check();
  const address=page.locator('#drawer [data-gce-form] [name=address]');
  await address.fill('Fictional review address');
  await address.focus();
  data={...data,cargo_lines:data.cargo_lines.map(l=>l.id==='cl2'?{...l,weight_kg:57}:l)};
  await refresh();
  await page.waitForFunction(()=>document.querySelector('#drawerBody [data-cargo-line="cl2"]')?.innerText.includes('57 kg'));
  assert.equal(await address.inputValue(),'Fictional review address');
  assert.equal(await address.evaluate(el=>el===document.activeElement),true);
  assert.deepEqual(reads,[{item:'cl2'}]);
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
  data={...data,shipments:data.shipments.map((s,i)=>i===0?{...s,current_location_label:'Fictional Erbil checkpoint'}:s)};
  await refresh();
  await page.locator('#drawerBody').getByText('Fictional Erbil checkpoint',{exact:true}).waitFor();
  await close();await page.waitForURL('**/#shipments');
  await view('receipt/r1');
  await drawer.waitFor({state:'visible'});
  assert.match(await heading.innerText(),/YW-2612-07/);
  assert.equal(await page.locator('#drawerBody [data-receipt=r1]').count(),1);
  data={...data,receipts:data.receipts.map(r=>r.id==='r1'?{...r,notes:'Fictional updated receipt evidence'}:r)};
  await refresh();
  await page.locator('#drawerBody').getByText('Fictional updated receipt evidence',{exact:true}).waitFor();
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
  await page.waitForFunction(()=>document.getElementById('drawerTitle')?.textContent==='Load 53');
  assert.equal(await rows.count(),2);
  data={...data,cargo_lines:data.cargo_lines.filter(l=>l.id!=='cl3')};
  await page.setViewportSize({width:1100,height:844});
  // Refresh via supported focus/visibility event without interacting with inert background.
  await refresh();
  await page.waitForFunction(()=>document.querySelectorAll('#drawerBody [data-cargo-line]').length===1);
  assert.equal(await rows.first().getAttribute('data-cargo-line'),'cl2');
  // Direct navigation never fetches an arbitrary id from the URL.
  assert.equal(seen.some(x=>/not-owned|missing|public-track/.test(x)),false);
  assert.deepEqual(writes,[],'only the explicit mock detail read, no writes');
  assert.deepEqual(errors,[]);
  console.log('PASS same-ID refresh for load/shipment/receipt, retained unsaved form/focus, translated heading, legacy/denied hashes, removed scope, no customer writes');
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
