// Isolate all identities, notification choices and history in this browser.
import assert from 'node:assert/strict';
import {launchStaffBrowser} from './harness/staff-page.mjs';
import {customerPayload,installMocks,seedSession} from './harness/mock-supabase.mjs';
const browser=await launchStaffBrowser(),baseURL=new URL(process.env.GC_SITE_URL||'http://127.0.0.1:8798').origin;
const customer=customerPayload();
Object.assign(customer.notification_preferences={},{in_app_enabled:true,whatsapp_enabled:false,email_enabled:true,sms_enabled:false,quiet_hours_start:null,quiet_hours_end:null});
const prior='33333333-2222-4111-8333-000000000001';
const settings={channel:true,eligible:true,tail:'23',consent:null,locale:null,history:[]};
const changes=[],order=[];
let ready=false,asked=0;
const account=(url,req)=>{
  if(req.method()!=='POST')return customer;
  const {action,data}=req.postDataJSON();
  assert.equal(action,'update_notification_preferences');
  order.push(['channel',data]);
  settings.channel=data.whatsapp_enabled;
  customer.notification_preferences=data;
  return {ok:true,preferences:data};
};
const service=(url,req)=>{
  if(req.method()==='GET')return {ok:true,count:0};
  const {action,data}=req.postDataJSON();
  if(action==='wa_status')asked++;
  if(action==='wa_consent'){
    order.push(['consent',settings.channel]);
    changes.push(data);
    settings.consent=data.enable?prior:null;
    settings.locale=data.language||null;
    settings.history=[{stage:'erbil',source:'cargo',created_at:'2026-12-18T13:00:00Z',state:'delivered'},
      {stage:'transit',source:'shipment',created_at:'2026-12-16T10:00:00Z',state:'read'}];
  }
  return {ok:true,ready,settings,rows:[],more:false,rates:[]};
};
try{
  const context=await browser.newContext({baseURL,viewport:{width:375,height:812},hasTouch:true,isMobile:true,
    reducedMotion:'reduce',serviceWorkers:'block',timezoneId:'Asia/Baghdad'});
  await context.route('**/*',r=>r.request().method()==='GET'&&new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
  await context.routeWebSocket('**/*',()=>{});
  await seedSession(context,'customer');
  const page=await context.newPage(),errors=[];
  page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));
  await installMocks(page,{role:'customer',overrides:{'fn:customer-self':account,'fn:business-controls':service}});
  await page.goto('/#settings');
  const card=page.locator('#waSubscription'),digits=card.locator('[name=digits]'),agree=card.locator('[name=agree]');
  const save=card.locator('[type=submit]');
  const status=card.locator('[data-wa-reason]');
  const reload=async()=>{
    await card.locator('[data-wa-refresh]').click();
    await page.locator('#waSubscription:not([aria-busy])').waitFor();
  };
  const fit=async label=>{
    const crosses=await page.locator('html,#waSubscription,#waSubscription *').evaluateAll(els=>els
      .filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+2).map(el=>[el.tagName,el.className,el.scrollWidth-el.clientWidth]));
    assert.deepEqual(crosses,[],label);
    if(process.env.GC_SHOTS){
      await card.scrollIntoViewIfNeeded();
      await card.screenshot({path:process.env.GC_SHOTS+'/'+label+'.png'});
    }
  };
  const again=async()=>{
    const before=asked;
    await page.evaluate(()=>{location.hash='overview';});
    await page.locator('[data-view=overview]:visible').waitFor();
    await page.evaluate(()=>{location.hash='settings';});
    await page.locator('#accountCard:visible').waitFor();
    for(let i=0;asked===before&&i<100;i++)await page.waitForTimeout(50);
    assert.ok(asked>before,'entering the settings asks for the state');
    await page.locator('#waSubscription:not([aria-busy])').waitFor({state:'attached'});
  };
  await page.locator('#accountCard:visible').waitFor();
  await again();
  assert.equal(await card.isVisible(),false,'a service that cannot send is not offered');
  assert.equal(await card.innerHTML(),'','and leaves nothing for a screen reader');
  ready=true;settings.eligible=false;
  await again();
  assert.match(await status.innerText(),/پشتیوانی/);
  assert.equal(await save.count(),0);
  await fit('wa-phone');
  settings.eligible=true;settings.channel=false;await reload();
  await digits.waitFor();
  assert.equal(await status.count(),0,'the channel needs no visit to another form');
  await save.click();
  assert.equal(changes.length,0);
  await digits.fill('٠١٢٣');
  await agree.check();
  for(const [lang,width] of [['ar',320],['en',768],['ckb',390]]){
    await page.setViewportSize({width,height:844});
    await page.evaluate(l=>window.GCLocale.set(l),lang);
    await page.locator('#waSubscription[lang="'+lang+'"]').waitFor();
    assert.equal(await card.getAttribute('dir'),lang==='en'?'ltr':'rtl');
    assert.equal(await digits.inputValue(),'٠١٢٣');
    assert.equal(await agree.isChecked(),true);
    await fit('wa-'+lang);
  }
  await save.click();
  await card.locator('details').waitFor();
  assert.deepEqual(changes,[{enable:true,digits:'0123',consent:'stages-v1',language:'ckb'}]);
  assert.deepEqual(order,[['channel',{in_app_enabled:true,whatsapp_enabled:true,email_enabled:true,sms_enabled:false,quiet_hours_start:null,quiet_hours_end:null}],
    ['consent',true]],'starting switches the channel on first and leaves the others as they were');
  await card.locator('summary').click();
  assert.equal(await card.locator('.row-item').count(),2);
  assert.match(await card.innerText(),/خوێندرایەوە/);
  await fit('wa-history');
  // Quiet hours are there for these messages too.
  await page.locator('#quietHours > summary').click();
  await page.locator('#prefQuietStart').fill('21:00');
  await page.locator('#prefQuietEnd').fill('21:00');
  await page.locator('#prefsForm [type=submit]').click();
  await page.locator('#prefsMsg').filter({hasText:'جیاواز'}).waitFor();
  assert.equal(order.length,2,'equal times are not saved');
  // An earlier choice in the old form switched the channel off: the card says that the messages are paused.
  settings.channel=false;await reload();
  assert.match(await status.innerText(),/ڕاگیراون/);
  assert.equal(await save.count(),1);
  // A service that stops later never hides the way out.
  settings.channel=true;ready=false;
  await again();
  assert.match(await status.innerText(),/چالاک نییە/);
  await save.click();
  await page.locator('#waSubscription:not([aria-busy])').waitFor();
  assert.equal(await save.count(),0);
  assert.match(await card.locator('#waMessage').innerText(),/پاشەکەوت/);
  assert.deepEqual(changes.at(-1),{enable:false,prior});
  await again();
  assert.equal(await card.isVisible(),false);
  assert.deepEqual(errors,[]);
  console.log('✓ Hidden until it can send, verified opt-in that switches the channel on, paused and changed phone states, consent preserved on translation, Arabic numerals, opt-out, quiet hours and status history');
  await context.close();
}finally{await browser.close()}
