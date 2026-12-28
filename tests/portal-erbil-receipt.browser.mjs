// Customer receipt status uses only the customer's own lines, never the truck's
// first scan or warehouse weighing as a substitute for all carton scans.
import assert from 'node:assert/strict';
import {launchStaffBrowser,setSiteLanguage,onlySiteGet} from './harness/staff-page.mjs';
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
  page.setDefaultTimeout(10000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const data=customerPayload();
  const line=(id,expected,in_erbil,extras={})=>({
    ...data.cargo_lines[2], id,load_id:id,load_code:'DEMO-'+id,boxes:expected,
    cartons:{expected,labelled:expected,in_erbil,delivered:0,available:true}, ...extras,
  });
  data.cargo_lines=[
    line('A',100,98), line('B',3,3,{weight_kg:null}), line('C',3,3,{erbil_choice:'forward',warehouse_ready:true}),
    line('K',3,3,{erbil_choice:'forward',warehouse_ready:false}),
    line('L',3,3,{erbil_choice:'pickup',warehouse_ready:true}),
    line('M',3,3,{erbil_choice:'hold',warehouse_ready:true}),
    line('N',3,3),
    line('Q',3,3,{erbil_instruction_unavailable:true}),
    line('O',3,3,{erbil_choice:'forward',warehouse_ready:true}),
    line('P',3,3,{load_id:'O',erbil_choice:'forward',warehouse_ready:false}),
    line('D',1,0,{cartons:{expected:1,in_erbil:1,labelled:1,available:false}}),
    line('E',1,1),line('F',1,0,{stage:'shipped',load_id:'E',erbil_arrived_at:null}),
    line('G',2,2,{billing_unit:'cbm',cbm:null}),
    line('H',1000,999,{boxes:0,erbil_arrived_at:null}),
    line('I',1,1,{packed_parcels:7,packed_cartons:1,shared_cartons:0}),
    line('J',1,0,{boxes:0,packed_parcels:2,packed_cartons:1,shared_cartons:1,load_id:'I'}),
  ];
  data.shipments=[];
  let reads=0;
  await installMocks(page,{role:'customer',overrides:{'fn:customer-self':()=>{reads++;return data;}}});
  await page.goto('/#shipments');
  const view=async(hash,key=hash)=>{
    await page.evaluate(name=>{location.hash=name;},hash);
    await page.locator('.view[data-view="'+key+'"]:visible').waitFor();
  };
  const loadOf=id=>'load/'+data.cargo_lines.find(row=>row.id===id).load_id;
  // Opens the page of the load and the row of these goods in it.
  const card=async id=>{
    await view(loadOf(id),'load');
    const row=page.locator('#loadBody [data-cargo-line="'+id+'"]');
    await row.waitFor();
    if(await row.evaluate(node=>node.tagName==='DETAILS'&&!node.open)) await row.locator('summary').first().click();
    return row;
  };
  const place=()=>page.locator('#loadBody .load-place');
  const where=id=>page.locator('#shipmentList [data-load="'+loadOf(id)+'"] .load-where');
  const words={
    ckb:['بەشێکی کاڵاکەت گەیشتووە','چاوەڕێی پشکنین','چاوەڕێی تەواوکردنی پشکنینی کۆگا','ئامادەیە بۆ گەیاندن'],
    ar:['وصل جزء من بضاعتك','بانتظار الفحص','بانتظار إكمال فحص المستودع','جاهز للتوصيل'],
    en:['Part of your shipment has arrived','awaiting verification','Warehouse checks in progress','Ready for delivery'],
  };
  for (const [lang,[partial,waiting,measuring,ready]] of Object.entries(words)) {
    await setSiteLanguage(page, lang);
    // Goods in one load that are not all there make the load partial, even when one of them is complete.
    await card('Q');
    assert.equal(await page.locator('#loadBody [data-onward]').count(),0);
    assert.equal(await page.locator('#loadBody [data-choice-retry]').count(),1);
    await card('E');
    assert.equal((await place().textContent()).trim(),partial);
    const a=await card('A');
    assert.equal((await place().textContent()).trim(),partial);
    const bar=a.locator('.cargo-cartons');
    await bar.evaluate(el=>el.scrollIntoView({behavior:"instant",block:"center"}));
    const contents=await bar.textContent();
    assert.match(contents,/98\s*\/\s*100/);
    assert.ok(contents.includes(waiting),contents);
    if(lang==='en') assert.doesNotMatch(contents,/[\u0600-\u06ff]/);
    for (const width of [320,390,1280]) {
      await page.setViewportSize({width,height:844});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),lang+' load page overflows at '+width);
    }
    await page.setViewportSize({width:390,height:844});
    if (process.env.GC_RECEIPT_SHOTS) await a.screenshot({path:process.env.GC_RECEIPT_SHOTS+'/customer-'+lang+'.png'});
    assert.equal(await (await card('H')).locator('.cargo-cartons i').evaluate(el=>el.style.getPropertyValue('--done')),'99%');
    assert.equal(await (await card('C')).locator('.cargo-cartons.is-complete').count(),1);
    assert.equal(await (await card('D')).locator('.cargo-cartons').count(),0);
    const packed=(await card('I')).locator('[data-packed-count]');
    assert.equal((await packed.locator('dd').textContent()).trim(),'7');
    assert.equal((await packed.locator('dt').textContent()).trim(),({ckb:'پارسێلی ئەم جۆرە لە ناو کارتۆن',ar:'طرود هذا الصنف المعبّأة',en:'Packed parcels of this type'})[lang]);
    const shared=({ckb:'هاوبەش لەگەڵ جۆرێکی تر',ar:'مشترك مع صنف آخر',en:'Shared with another item type'})[lang];
    assert.ok((await (await card('J')).locator('.load-facts small').allTextContents()).map(text=>text.trim()).includes(shared),shared);
    await view('shipments');
    await where('A').waitFor();
    await where('A').scrollIntoViewIfNeeded();
    const summary=await where('A').textContent();
    assert.ok(summary.includes(partial)&&summary.includes(waiting),summary);
    assert.ok((await where('C').textContent()).includes(ready),await where('C').textContent());
    for (const id of ['A','B','D','F','G','H','K','L','M','N','O','Q']) assert.ok(!(await where(id).textContent()).includes(ready),id);
    const pickup={ckb:'ئامادەیە بۆ وەرگرتن لە ئۆفیسی هەولێر',ar:'جاهز للاستلام من مكتب أربيل',en:'Ready for pickup at the Erbil office'}[lang];
    assert.ok((await where('L').textContent()).includes(pickup),'pickup without forwarding');
    assert.ok(!(await where('M').textContent()).includes(pickup),'hold is not collection');
    for(const id of ['K','O'])assert.ok((await where(id).textContent()).includes(measuring),'check entire batch '+id);
    for (const id of ['B','G']) assert.ok((await where(id).textContent()).includes(measuring),id);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    console.log('✓ '+lang+' the page of a load and its card agree on incomplete, unavailable and measured receipts');
  }
  await card('Q');
  const before=reads, retry=page.locator('#loadBody [data-choice-retry]');
  await retry.click();
  await page.waitForFunction(()=>document.querySelector('#loadBody [data-choice-retry]:not([disabled])'));
  assert.equal(reads,before+1);
  assert.equal(await page.locator('#loadBody [data-onward]').count(),0);
  const q=data.cargo_lines.find(row=>row.id==='Q');
  Object.assign(q,{erbil_instruction_unavailable:false,warehouse_ready:true,erbil_choice:'pickup'});
  await retry.click();
  await page.locator('#loadBody [data-onward][data-choice=pickup]').waitFor();
  assert.equal(await retry.count(),0);
  assert.equal(reads,before+2);
  assert.deepEqual(errors,[]);
  await context.close();
} finally { await browser.close(); }
