// Private customer journeys. All sessions, API responses and codes are synthetic.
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
  const item='00000000-0000-4000-8000-000000000088',time='2026-12-19T14:01:00Z';
  data.cargo_lines=[{...data.cargo_lines[2],id:item,stage:'erbil',erbil_arrived_at:time,
    delivered_at:null,boxes:1,packed_parcels:7,packed_cartons:1,
    cartons:{in_erbil:1,labelled:1,expected:1,available:true}}];
  const calls=[];
  let protectedLine=false,failNext=false;
  const reply=(url,req)=>{
    if(req.method()!=='POST')return data;
    const {action,data:d}=req.postDataJSON();
    calls.push({action,d});
    if(failNext){failNext=false;return {ok:false}}
    if(action==='parcel_journey')return {ok:true,journey:{item,rows:Array.from({length:d.skip?7:40},(_,n)=>({
      selected:true,item_type:'<img onerror="bad">',tracking:'JTE30000000'+String(101+n+d.skip),carton:'GCC-AAA-0001',
      received_on:n+d.skip===1?'2026-12-19':'2026-12-18',sealed_at:time,loaded_at:time,received_at:time})),
      shipped_at:time,arrived_at:time,can_issue:true,protected:protectedLine,more:!d.skip}};
    if(action==='receipt_code'){protectedLine=true;return {ok:true,pin:'01239876',expires_at:new Date(Date.now()+600000).toISOString(),lifetime:600}}
    if(action==='receipt_cancel'){protectedLine=false;return {ok:true,cancelled:true}}
    return data;
  };
  await installMocks(page,{role:'customer',overrides:{'fn:customer-self':reply}});
  let moduleRequests=0;
  page.on('request',r=>{if(r.url().includes('/app/parcel-journey'))moduleRequests++});
  // The address in older messages opens the list. The load has the parcels of its goods.
  await page.goto('/#cargo');
  await page.locator('#shipmentList [data-load^="load/"] .load-open').click();
  const open=page.locator('#loadBody [data-journey="'+item+'"]');
  await open.waitFor();
  assert.equal(moduleRequests,0);
  assert.equal(calls.length,0);
  const host=page.locator('[data-journey-body]:visible');
  const b=key=>host.locator('[data-jump="'+key+'"]');
  for(const [lang,w,label,origin] of [['ckb',390,'سکانی بارکردن','وەرگیرا لە کۆگای نێرەر'],['ar',320,'مسح التحميل','الاستلام في مستودع الإرسال'],['en',390,'Loading scan','Received at origin']]){
    await page.setViewportSize({width:w,height:844});
    await setSiteLanguage(page, lang);
    await open.click();
    await b('issue').waitFor();
    assert.equal(await host.locator('details').count(),40);
    assert.equal(await host.locator('img').count(),0);
    await host.locator('summary').first().click();
    assert.ok((await host.locator('details[open]').innerText()).includes(label));
    // Goods entered in Erbil without their day at the origin carry the day of arrival. Nobody received them there that day.
    assert.deepEqual(await host.locator('details').evaluateAll((rows,word)=>rows.slice(0,3).map(row=>row.textContent.includes(word)),origin),[true,false,true]);
    await b('more').click();
    await b('more').waitFor({state:'detached'});
    assert.equal(await host.locator('details').count(),47);
    await b('issue').click();
    const secret=host.locator('[data-pin] strong');
    await secret.waitFor();assert.equal(await secret.textContent(),'01239876');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.ok(await page.evaluate(()=>!JSON.stringify([localStorage,sessionStorage,location.href]).includes('01239876')));
    if(process.env.GC_RECEIPT_SHOTS){
      await host.scrollIntoViewIfNeeded();
      await host.evaluate(h=>h.scrollIntoView({block:'start'}));
      await page.screenshot({path:process.env.GC_RECEIPT_SHOTS+'/journey-'+lang+'.png'});
    }
    await b('hide').click();
    await secret.waitFor({state:'detached'});
    await open.click();
    await open.click();
    await b('cancel').waitFor();
    assert.equal(await secret.count(),0,'secret not reread');
    page.once('dialog',d=>d.accept());
    await b('cancel').click();
    await b('cancel').waitFor({state:'detached'});
    assert.equal(protectedLine,false);
    await open.click();
    console.log('✓ '+lang+' line-scoped stages, 40+7 labels, receipt opt-in, code cleared, confirmed cancellation, '+w+'px');
  }
  failNext=true;
  await open.click();await host.locator('[data-failure] [data-jump="read"]').click();await b('issue').waitFor();
  await page.locator('.topbar-actions a[href="#notifications"]').click();
  await page.locator('[data-view=notifications] a[href="#settings"]').click();
  await page.locator('[data-view=settings]:visible').waitFor();
  assert.equal(await page.locator('[data-pin]').count(),0);
  assert.ok(calls.every(({action,d})=>['parcel_journey','receipt_code','receipt_cancel'].includes(action)&&d.item===item&&!d.customer&&!d.user));
  assert.equal(calls.filter(c=>c.action==='receipt_code').length,3);
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('✓ On-demand load, retry, notification settings with no enrollment, no browser persistence');
}finally{await browser.close()}
