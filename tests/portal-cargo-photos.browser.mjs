// Private gallery uses the current customer session and server-owned URLs.
import assert from 'node:assert/strict';
import { checkWaybillLayout } from './harness/waybill-layout.mjs';
import {launchStaffBrowser,onlySiteGet,setSiteLanguage} from './harness/staff-page.mjs';
import {customerPayload,seedSession,installMocks} from './harness/mock-supabase.mjs';
const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const browser = await launchStaffBrowser();
try {
  const context=await browser.newContext({baseURL,viewport:{width:390,height:844},isMobile:true,
    hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block',timezoneId:'Asia/Baghdad'});
  await context.route('**/*',onlySiteGet(baseURL));
  await context.routeWebSocket('**/*',()=>{});
  await seedSession(context,'customer');
  const page=await context.newPage();
  const errors=[], requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(10000);
  const data=customerPayload();
  const item='00000000-0000-4000-8000-000000000953';
  const image=n=>baseURL+'/__gallery_fixture/'+n;
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  await page.route('**/__gallery_fixture/*',route=>route.fulfill({status:200,contentType:'image/png',body:png}));
  const codes=Array.from({length:28},(_,n)=>'JTE30000000'+String(n+1).padStart(4,'0'));
  data.cargo_lines=[{...data.cargo_lines[2],id:item,load_id:'L1',load_code:'54',stage:'origin',pieces:28,boxes:0,
    dubai_photos:Array.from({length:8},(_,n)=>image(n)),dubai_photo_count:28,erbil_photos:[],erbil_photo_count:0,delivery_photos:[],delivery_photo_count:0}];
  data.shipments=[];
  let fail=true;
  await installMocks(page,{role:'customer',overrides:{'fn:customer-self':(_,req)=>{
    const body=req.method()==='POST'?req.postDataJSON():{};
    if (body.action!=='cargo_photos') return data;
    requests.push(body.data);
    const {skip}=body.data;
    if(fail){fail=false;return {ok:false};}
    return {ok:true,gallery:{total:codes.length,skip,photos:codes.slice(skip,skip+24).map((tracking,n)=>({
      tracking,stage:'dubai',index:skip+n,url:image(skip+n),
    }))}};
  }}});
  await page.goto('/#shipments');
  await page.locator('.view[data-view="shipments"]:visible').waitFor();
  await page.evaluate(()=>{location.hash='load/L1';});
  const row=page.locator('#loadBody [data-cargo-line="'+item+'"]');
  await row.waitFor();
  if(await row.evaluate(node=>node.tagName==='DETAILS'&&!node.open)) await row.locator('summary').first().click();
  assert.equal(requests.length,0);
  await row.locator('[data-photos] summary').first().click();
  await row.locator('[data-gallery-retry]').waitFor();
  assert.equal(await row.locator('[data-gallery-body] img').count(),8,'failed full view keeps the signed previews');
  await row.locator('[data-gallery-retry]').click();
  const cards=row.locator('.cargo-photo-codes');
  await cards.waitFor();
  assert.deepEqual(await cards.locator('bdi').allTextContents(),codes.slice(0,24));
  assert.equal(await cards.evaluate(el=>el.scrollWidth<=el.clientWidth+2),true);
  await checkWaybillLayout(page, cards);
  await row.locator('[data-gallery-page="24"]').click();
  await row.locator('[data-goods-gallery][data-page="24"]').waitFor();
  assert.deepEqual(await cards.locator('bdi').allTextContents(),codes.slice(24));
  assert.deepEqual(requests,[{item,skip:0},{item,skip:0},{item,skip:24}]);
  for (const [language, heading, previous] of [
    ['en','Photos and tracking','Previous'], ['ar','الصور وأرقام التتبع','السابق'], ['ckb','وێنە و تراک نەمبەر','پێشوو'],
  ]) {
    await setSiteLanguage(page,language);
    await row.locator('[data-gallery-status]').filter({hasText:heading}).waitFor();
    assert.equal(await row.locator('.cargo-photo-codes + .actions button').first().textContent(),previous);
    assert.deepEqual(await cards.locator('bdi').allTextContents(),codes.slice(0,24),'tracking stays unchanged in '+language);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS authenticated customer opens 28 photos with codes, retry after a failed read, correct pages and no owner or path in request');
} finally {await browser.close();}
