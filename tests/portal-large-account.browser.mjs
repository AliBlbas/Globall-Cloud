// A returning customer with the full response size. No production accounts,
// keys, analytics, messages, payments or API mutations are used.
import assert from 'node:assert/strict';
import {launchStaffBrowser} from './harness/staff-page.mjs';
import {customerPayload, seedSession, installMocks} from './harness/mock-supabase.mjs';

const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const browser = await launchStaffBrowser();
try {
  const context = await browser.newContext({
    baseURL, viewport:{width:390,height:844}, isMobile:true, hasTouch:true,
    reducedMotion:'reduce', serviceWorkers:'block', timezoneId:'Asia/Baghdad',
  });
  await context.route('**/*',route=>{
    const req=route.request();
    return req.method()==='GET' && new URL(req.url()).origin===baseURL ? route.continue() : route.abort();
  });
  await context.routeWebSocket('**/*',()=>{});
  await seedSession(context,'customer');
  const page=await context.newPage();
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const data=customerPayload();
  data.shipments=Array.from({length:100},(_,i)=>({...data.shipments[i%3],id:'test-'+i,tracking_id:'DEMO-'+(7000+i)}));
  // The first load spans several batches. Later batches cross load boundaries.
  data.cargo_lines=Array.from({length:120},(_,i)=>{
    const n=i<35 ? 0 : i<67 ? 1 : 2;
    return {...data.cargo_lines[1],id:'item-'+i,stage:n===2?'delivered':'dubai',item_type:'ITEM-'+(3000+i),
      load_id:'group-'+n,load_code:'TESTLOAD-'+n,amount_usd:10,amount_iqd:15000,boxes:2};
  });
  data.receipts=[{id:'private-receipt',notes:'DEMO-RECEIPT',photos:[]}];
  let gets=0;
  const seen=await installMocks(page,{role:'customer',overrides:{
    'fn:customer-self':()=>{gets++;return data;},
    'fn:business-controls':(url,r)=>r.method()==='GET'?{ok:true,count:2}:
      {ok:true,page:0,more:false,rows:[{source:'shipment',item_id:'test-0',eta_day:'2026-12-30',days_left:3}]},
  }});
  const view=async name=>{
    await page.evaluate(tab=>{location.hash=tab;},name);
    await page.locator('.view[data-view="'+name+'"]:visible').waitFor();
  };
  const count=async (selector,n)=>{
    try {
      await page.waitForFunction(([s,size])=>document.querySelectorAll(s).length===size,[selector,n]);
    } catch (e) {
      console.error({selector,expected:n,actual:await page.locator(selector).count(),errors,
        position:await page.evaluate(()=>({y:scrollY,h:innerHeight,footers:[...document.querySelectorAll('.list-more')].map(el=>el.getBoundingClientRect().top)}))});
      throw e;
    }
  };
  const press=async selector=>{
    const button=page.locator(selector);
    await button.evaluate(el=>el.focus({preventScroll:true}));
    await page.keyboard.press('Enter');
  };
  const ships='#shipmentList .ship', lines='#cargoList .cargo-line';
  const search=page.locator('#shipmentSearch');
  const next='#shipmentList + .list-more [data-next]';
  await page.goto('/#overview');
  await count('#activeShipments button',4);
  assert.equal(await page.locator('#kpiShipments').textContent(),'220');
  assert.equal(await page.locator(ships+', '+lines+', #receiptList article').count(),0);
  assert.equal(await page.locator('link[href*="gc-care.css"]').count(),0);
  assert.equal(seen.some(x=>x.includes('case_count=')),false);
  await page.locator('#activeShipments button').first().click();
  await page.locator('#drawer [data-open-care="new"]').waitFor();
  await page.locator('#drawer button[data-close-drawer]').first().click();
  await view('shipments');
  await count(ships,24);
  await page.evaluate(()=>window.GCLocale.set('en'));
  assert.equal(await page.locator(next).textContent(),'Show more');
  await page.evaluate(()=>window.GCLocale.set('ar'));
  assert.equal(await page.locator(next).textContent(),'عرض المزيد');
  await page.evaluate(()=>window.GCLocale.set('ckb'));
  assert.equal(await page.locator(next).textContent(),'زیاتر پیشان بدە');
  for(const [term,id,name] of [['demo-7099','data-shipment','test-99'],['item-3119','data-cargo-open','item-119']]){
    await search.fill(term);
    await count(ships,1);
    assert.equal(await page.locator(ships).getAttribute(id),name);
    assert.equal(await page.locator(next).count(),0);
  }
  await search.fill('no-matching-parcel');
  await count(ships,0);
  await search.fill('');
  await count(ships,24);
  await page.locator('#shipmentList + .list-more').evaluate(el=>el.scrollIntoView({block:'end',behavior:'instant'}));
  await count(ships,48);
  await press(next);
  await count(ships,72);
  await press('#shipmentList + .list-more [data-all]');
  await count(ships,220);
  const ids=await page.locator(ships).evaluateAll(nodes=>nodes.map(node=>node.dataset.cargoOpen||node.dataset.shipment));
  assert.equal(new Set(ids).size,220);
  assert.ok(ids.includes('item-119') && ids.includes('test-99'));
  assert.equal(await page.locator(next).count(),0);
  assert.equal(await page.locator('#shipmentList [data-shipment="test-0"] [data-arrival]:not([hidden])').count(),1);
  console.log('✓ Overview skips hidden cards. All 220 rows are searchable immediately and reachable once by scrolling or keyboard in three languages');

  await view('cargo');
  await count(lines,12);
  const title=page.locator('#cargoList .cargo-load-head').first();
  const totals=await title.innerText();
  assert.match(totals,/35/);
  assert.match(totals,/70/);
  assert.match(totals,/350/);
  await press('#cargoList + .list-more [data-next]');
  await count(lines,24);
  assert.equal(await title.innerText(),totals);
  await press('#cargoList + .list-more [data-all]');
  await count(lines,120);
  assert.deepEqual(await page.locator('#cargoList .cargo-load').evaluateAll(groups=>groups.map(g=>g.querySelectorAll('.cargo-line').length)),[35,32,53]);
  assert.deepEqual(await page.locator(lines).evaluateAll(ns=>ns.map(n=>n.dataset.cargoLine)),data.cargo_lines.map(x=>x.id));
  assert.equal(await title.innerText(),totals);
  assert.equal(await page.locator('#cargoList [data-cargo-line="item-119"] [data-open-care="activity"]').count(),1);
  await page.locator('[data-cargo-filter="delivered"]').click();
  await count(lines,12);
  await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
  await count(lines,53);
  assert.equal(await page.locator('#cargoList .cargo-load').count(),1);
  await view('warehouse');
  await page.locator('#receiptList [data-receipt="private-receipt"]').waitFor();
  assert.equal(gets,1,'tab changes must not refetch the account');
  console.log('✓ Cargo uses complete load totals across batch boundaries, with no duplicate lines, headers or account requests');

  await view('overview');
  data.shipments=[{...data.shipments[0],tracking_id:'UPDATED-0001'}];
  data.cargo_lines=[];
  data.receipts=[];
  // Refresh is a desktop control. Mobile refreshes on focus or realtime events.
  await page.setViewportSize({width:1100,height:844});
  await page.locator('[data-reload]:visible').first().click();
  await page.waitForFunction(()=>document.getElementById('kpiShipments').textContent==='1');
  assert.equal(await page.locator(ships+', '+lines+', #receiptList article, .list-more').count(),0);
  await view('shipments');
  await count(ships,1);
  assert.match(await page.locator(ships).innerText(),/UPDATED-0001/);
  await search.fill('demo-7099');
  await count(ships,0);
  await search.fill('');
  await page.locator(ships).click();
  await page.locator('#drawer [data-open-care]').first().waitFor();
  await page.route('**/functions/v1/customer-self*',route=>route.request().method()!=='GET'?route.fallback():
    route.fulfill({status:403,json:{error:'Blocked'},headers:{'Access-Control-Allow-Origin':'*'}}));
  await page.locator('[data-reload]').first().evaluate(b=>b.click());
  await page.waitForFunction(()=>document.getElementById('kpiShipments').textContent==='—');
  assert.equal(await page.locator('#drawer').isHidden(),true);
  assert.equal(await page.locator('#drawerBody').textContent(),'');
  assert.equal(await page.locator(ships+', '+lines+', .list-more').count(),0);
  assert.deepEqual(errors,[]);
  console.log('✓ Account refresh invalidates old searches and signed-in lists. A blocked account closes the drawer and releases card content');
} finally {
  await browser.close();
}
