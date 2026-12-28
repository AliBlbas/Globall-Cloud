// A returning customer with the full response size. No production accounts,
// keys, analytics, messages, payments or API mutations are used.
import assert from 'node:assert/strict';
import {launchStaffBrowser,onlySiteGet,setSiteLanguage} from './harness/staff-page.mjs';
import {customerPayload, seedSession, installMocks} from './harness/mock-supabase.mjs';

const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const browser = await launchStaffBrowser();
try {
  const context = await browser.newContext({
    baseURL, viewport:{width:390,height:844}, isMobile:true, hasTouch:true,
    reducedMotion:'reduce', serviceWorkers:'block', timezoneId:'Asia/Baghdad',
  });
  await context.route('**/*',onlySiteGet(baseURL));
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
  const cards='#shipmentList .load-card', lines='#loadLines [data-cargo-line]';
  const search=page.locator('#shipmentSearch');
  const next='#shipmentList + .list-more [data-next]';
  await page.goto('/#overview');
  await count('#homeLoads .load-card',2);
  // Two loads and 67 shipments are on their way. What was delivered and the receipt are not counted.
  assert.equal(await page.locator('#kpiShipments').textContent(),'69');
  assert.equal(await page.locator('#sidebar [data-count="shipments"]').textContent(),'69');
  assert.equal(await page.locator(cards+', #loadBody [data-cargo-line]').count(),0);
  assert.equal(await page.locator('link[href*="gc-care.css"]').count(),0);
  assert.equal(seen.some(x=>x.includes('case_count=')),false);
  await page.locator('#homeLoads .load-open').first().click();
  await page.locator('#loadBody [data-open-care="new"]').first().waitFor();
  await page.goBack();
  await page.locator('.view[data-view="overview"]:visible').waitFor();
  await page.locator('#homeLoads .load-open').first().click();
  await page.locator('.view[data-view="load"] .back-link').click();
  await page.locator('.view[data-view="shipments"]:visible').waitFor();
  await count(cards,24);
  await setSiteLanguage(page,'en');
  assert.equal(await page.locator(next).textContent(),'Show more');
  await setSiteLanguage(page,'ar');
  assert.equal(await page.locator(next).textContent(),'عرض المزيد');
  await setSiteLanguage(page,'ckb');
  assert.equal(await page.locator(next).textContent(),'زیاتر پیشان بدە');
  for(const [term,key] of [['demo-7099','shipment/test-99'],['item-3119','load/group-2']]){
    await search.fill(term);
    await count(cards,1);
    assert.equal(await page.locator(cards).getAttribute('data-load'),key);
    assert.equal(await page.locator(next).count(),0);
  }
  await search.fill('no-matching-parcel');
  await count(cards,0);
  await search.fill('');
  await count(cards,24);
  await page.locator('#shipmentList + .list-more').evaluate(el=>el.scrollIntoView({block:'end',behavior:'instant'}));
  await count(cards,48);
  await press(next);
  await count(cards,72);
  await press('#shipmentList + .list-more [data-all]');
  await count(cards,104);
  const keys=await page.locator(cards).evaluateAll(nodes=>nodes.map(node=>node.dataset.load));
  assert.equal(new Set(keys).size,104);
  for(const key of ['load/group-0','load/group-2','shipment/test-99','receipt/private-receipt']) assert.ok(keys.includes(key),key);
  assert.equal(await page.locator(next).count(),0);
  assert.equal(await page.locator('#shipmentList [data-load="shipment/test-0"] [data-arrival]:not([hidden])').count(),1);
  for(const [tile,n] of [['dubai',35],['road',34],['erbil',0]])
    assert.equal(await page.locator('[data-shipment-filter="'+tile+'"] b').textContent(),String(n),tile);
  console.log('✓ Home skips hidden cards. All 104 cards are searchable immediately and reachable once by scrolling or keyboard in three languages');

  // The page of a load with 35 kinds of goods. The one opened before had 12 rows as well: wait for this one.
  const opened=page.locator('.view[data-view="load"]:visible');
  await page.locator('#shipmentList [data-load="load/group-0"] .load-open').click();
  await opened.waitFor();
  await count(lines,12);
  const top=page.locator('#loadBody .load-card');
  const totals=await top.innerText();
  assert.match(totals,/35/);
  assert.match(totals,/70/);
  assert.match(totals,/350/);
  // These rows are short: once the reader is near their end, the others follow by themselves.
  await press('#loadLines + .list-more [data-next]');
  await count(lines,35);
  assert.deepEqual(await page.locator(lines).evaluateAll(ns=>ns.map(n=>n.dataset.cargoLine)),data.cargo_lines.slice(0,35).map(x=>x.id));
  assert.equal(await top.innerText(),totals);
  assert.equal(await page.locator('#loadLines [data-cargo-line="item-34"] [data-open-care="activity"]').count(),1);
  // Back in the list every card is still there.
  await page.locator('.view[data-view="load"] .back-link').click();
  await count(cards,104);
  const distantLink=page.locator('#shipmentList [data-load="load/group-2"] .load-open');
  await page.evaluate(()=>{
    window.hitPair=[];
    for(const kind of ['pointerdown','pointerup']){
      document.addEventListener(kind,e=>window.hitPair.push(e.target.closest('a')?.getAttribute('href')),{once:true,capture:true});
    }
  });
  await distantLink.click();
  assert.deepEqual(await page.evaluate(()=>window.hitPair),['#load/group-2','#load/group-2'],'a late layout shift must not move the link between press and release');
  await opened.waitFor();
  assert.equal(new URL(page.url()).hash,'#load/group-2');
  await count(lines,12);
  await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
  await count(lines,53);
  await view('shipments');
  assert.equal(gets,1,'opening pages must not refetch the account');
  console.log('✓ One load uses complete totals across batch boundaries, with no duplicate lines or account requests');

  await view('overview');
  data.shipments=[{...data.shipments[0],tracking_id:'UPDATED-0001'}];
  data.cargo_lines=[];
  data.receipts=[];
  // Refresh is a desktop control. Mobile refreshes on focus or realtime events.
  await page.setViewportSize({width:1100,height:844});
  await page.locator('[data-reload]:visible').first().click();
  await page.waitForFunction(()=>document.getElementById('kpiShipments').textContent==='1');
  assert.equal(await page.locator(cards+', #loadBody [data-cargo-line], .list-more').count(),0);
  await view('shipments');
  await count(cards,1);
  assert.match(await page.locator(cards).innerText(),/UPDATED-0001/);
  assert.equal(await search.isVisible(),false,'one card needs no search');
  await page.locator(cards+' .load-open').click();
  await page.locator('#loadBody [data-open-care]').first().waitFor();
  await page.route('**/functions/v1/customer-self*',route=>route.request().method()!=='GET'?route.fallback():
    route.fulfill({status:403,json:{error:'Blocked'},headers:{'Access-Control-Allow-Origin':'*'}}));
  await page.locator('[data-reload]').first().evaluate(b=>b.click());
  await page.waitForFunction(()=>document.getElementById('kpiShipments').textContent==='—');
  assert.equal(await page.locator('#loadBody').textContent(),'');
  assert.equal(await page.locator(cards+', #homeLoads .load-card, .list-more').count(),0);
  assert.deepEqual(errors,[]);
  console.log('✓ Account refresh invalidates old searches and signed-in lists. A blocked account empties the open load and the lists');
} finally {
  await browser.close();
}
