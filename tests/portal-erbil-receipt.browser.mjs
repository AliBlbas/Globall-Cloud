// Customer receipt status uses only the customer's own lines, never the truck's
// first scan or warehouse weighing as a substitute for all carton scans.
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
  page.setDefaultTimeout(10000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const data=customerPayload();
  const line=(id,expected,in_erbil,extras={})=>({
    ...data.cargo_lines[2], id,load_id:id,load_code:'DEMO-'+id,boxes:expected,
    cartons:{expected,labelled:expected,in_erbil,delivered:0,available:true}, ...extras,
  });
  data.cargo_lines=[
    line('A',100,98), line('B',3,3,{weight_kg:null}), line('C',3,3),
    line('D',1,0,{cartons:{expected:1,in_erbil:1,labelled:1,available:false}}),
    line('E',1,1),line('F',1,0,{stage:'shipped',load_id:'E',erbil_arrived_at:null}),
    line('G',2,2,{billing_unit:'cbm',cbm:null}),
    line('H',1000,999,{boxes:0,erbil_arrived_at:null}),
    line('I',1,1,{packed_parcels:7,packed_cartons:1,shared_cartons:0}),
    line('J',1,0,{boxes:0,packed_parcels:2,packed_cartons:1,shared_cartons:1,load_id:'I'}),
  ];
  data.shipments=[];
  await installMocks(page,{role:'customer',overrides:{'fn:customer-self':()=>data}});
  await page.goto('/#cargo');
  const view=async key=>{
    await page.evaluate(name=>{location.hash=name;},key);
    await page.locator('.view[data-view="'+key+'"]:visible').waitFor();
  };
  const card=id=>page.locator('#cargoList [data-cargo-line="'+id+'"]');
  const where=id=>page.locator('#shipmentList .ship-goods[data-cargo-open="'+id+'"] .ship-where');
  const words={
    ckb:['بەشێکی کاڵاکەت گەیشتووە','چاوەڕێی پشکنین','چاوەڕێی تەواوکردنی پشکنینی کۆگا','ئامادەیە بۆ گەیاندن'],
    ar:['وصل جزء من بضاعتك','بانتظار الفحص','بانتظار إكمال فحص المستودع','جاهز للتوصيل'],
    en:['Part of your shipment has arrived','awaiting verification','Warehouse checks in progress','Ready for delivery'],
  };
  for (const [lang,[partial,waiting,measuring,ready]] of Object.entries(words)) {
    await view('cargo');
    await card('A').waitFor();
    await page.evaluate(code=>window.GCLocale.set(code),lang);
    const header=id=>card(id).locator('xpath=ancestor::section[1]').locator('.cargo-load-head .pill');
    assert.equal((await header('A').textContent()).trim(),partial);
    assert.equal((await header('E').textContent()).trim(),partial);
    assert.equal((await card('A').locator('.receipt-head .pill').textContent()).trim(),partial);
    const bar=card('A').locator('.cargo-cartons');
    await bar.evaluate(el=>el.scrollIntoView({behavior:"instant",block:"center"}));
    await bar.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(el.clientHeight)))));
    const contents=await bar.textContent();
    assert.match(contents,/98\s*\/\s*100/);
    assert.ok(contents.includes(waiting),contents);
    if(lang==='en') assert.doesNotMatch(contents,/[\u0600-\u06ff]/);
    assert.equal(await card('H').locator('.cargo-cartons i').evaluate(el=>el.style.getPropertyValue('--done')),'99%');
    assert.equal(await card('C').locator('.cargo-cartons.is-complete').count(),1);
    assert.equal(await card('D').locator('.cargo-cartons').count(),0);
    const packed=card('I').locator('[data-packed-count]');
    assert.equal((await packed.locator('dd').textContent()).trim(),'7');
    assert.equal((await packed.locator('dt').textContent()).trim(),({ckb:'پارسێلی ئەم جۆرە لە ناو کارتۆن',ar:'طرود هذا الصنف المعبّأة',en:'Packed parcels of this type'})[lang]);
    assert.equal((await card('J').locator('.facts small').first().textContent()).trim(),({ckb:'هاوبەش لەگەڵ جۆرێکی تر',ar:'مشترك مع صنف آخر',en:'Shared with another item type'})[lang]);
    for (const width of [320,390,1280]) {
      await page.setViewportSize({width,height:844});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),lang+' cargo overflows at '+width);
    }
    await page.setViewportSize({width:390,height:844});
    if (process.env.GC_RECEIPT_SHOTS) await card('A').screenshot({path:process.env.GC_RECEIPT_SHOTS+'/customer-'+lang+'.png'});
    await view('shipments');
    await where('A').waitFor();
    await where('A').scrollIntoViewIfNeeded();
    const summary=await where('A').textContent();
    assert.ok(summary.includes(partial)&&summary.includes(waiting),summary);
    assert.ok((await where('C').textContent()).includes(ready),await where('C').textContent());
    for (const id of ['A','B','D','F','G','H']) assert.ok(!(await where(id).textContent()).includes(ready),id);
    for (const id of ['B','G']) assert.ok((await where(id).textContent()).includes(measuring),id);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    console.log('✓ '+lang+' customer cargo and shipments agree on incomplete, unavailable and measured receipts');
  }
  assert.deepEqual(errors,[]);
  await context.close();
} finally { await browser.close(); }
