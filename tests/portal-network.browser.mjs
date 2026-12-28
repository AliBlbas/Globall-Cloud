// A real portal bundle, mobile browser, isolated account and synthetic HTTP failures.
import assert from 'node:assert/strict';
import {launchStaffBrowser, onlySiteGet, setSiteLanguage} from './harness/staff-page.mjs';
import {customerPayload, installMocks, seedSession} from './harness/mock-supabase.mjs';

const baseURL=new URL(process.env.GC_SITE_URL||'http://127.0.0.1:8788').origin;
const browser=await launchStaffBrowser();
try {
  const context=await browser.newContext({baseURL,viewport:{width:375,height:812},hasTouch:true,isMobile:true,
    serviceWorkers:'block',timezoneId:'Asia/Baghdad',reducedMotion:'reduce'});
  await context.route('**/*',onlySiteGet(baseURL));
  await context.routeWebSocket('**/*',()=>{});
  await seedSession(context,'customer');
  const page=await context.newPage();
  page.setDefaultTimeout(20000);
  const account=customerPayload(),writes=[],errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await installMocks(page,{role:'customer'});
  const headers={'access-control-allow-origin':'*'};
  let next='good', reads=0, release, loseConfirmation=false;
  await page.route('**/functions/v1/customer-self*',async route=>{
    const request=route.request();
    if(request.method()==='OPTIONS')return route.fallback();
    if(request.method()==='POST'){
      const {action,data}=request.postDataJSON();
      writes.push(action);
      assert.equal(action,'update_profile');
      account.profile.name=data.full_name;
      if (loseConfirmation) {
        loseConfirmation=false;
        return route.fulfill({headers,status:200,contentType:'application/json',body:'{"ok":'});
      }
      return route.fulfill({headers,json:{ok:true,profile:account.profile}});
    }
    assert.equal(request.method(),'GET');
    const mode=next;
    next='good';reads++;
    if(mode==='cut')return route.fulfill({headers,status:200,contentType:'application/json',body:'{"profile":'});
    if(mode==='blocked')return route.fulfill({headers,status:403,json:{error:'Blocked'}});
    if(mode==='busy')return route.fulfill({headers,status:503,json:{error:'Busy'}});
    if(mode==='rate')return route.fulfill({headers:{...headers,'retry-after':'45'},status:429,json:{error:'Slow down'}});
    if(mode==='empty')return route.fulfill({headers,json:{profile:account.profile,shipments:[]}});
    if(mode==='hang'){
      const stale=structuredClone(account);
      stale.profile.name='Obsolete';
      await new Promise(resolve=>{release=resolve;});
      return route.fulfill({headers,json:stale}).catch(()=>{});
    }
    return route.fulfill({headers,json:account});
  });
  const alert=page.locator('#accountAlert'),retry=alert.locator('[data-reload]');
  const refresh=()=>page.locator('.topbar-actions [data-reload]').evaluate(b=>b.click());
  const online=on=>page.evaluate(on=>{
    Object.defineProperty(navigator,'onLine',{value:on,configurable:true});
    dispatchEvent(new Event(on?'online':'offline'));
  },on);
  const readDone=()=>page.waitForFunction(()=>!document.querySelector('.topbar-actions [data-reload]').disabled);
  const ready=async()=>{
    await alert.waitFor({state:'hidden'});
    await readDone();
  };
  const photo=async name=>{
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.ok(await retry.isVisible() && await retry.evaluate(el=>el.getBoundingClientRect().height>=42));
    if(process.env.GC_SHOTS)await page.screenshot({path:process.env.GC_SHOTS+'/network-'+name+'.png'});
  };

  next='busy';
  await page.goto('/#shipments');
  await retry.waitFor();
  assert.equal(reads,1);
  await page.locator('#shipmentList .load-card').first().waitFor();
  await ready();
  assert.equal(reads,2,'one safe read after a transient failure');
  const initial=await page.locator('#shipmentList .load-card').count();
  const balance=await page.locator('#kpiDue').textContent();
  assert.ok(initial && balance);
  for(const mode of ['cut','empty']){
    next=mode;
    await refresh();
    await retry.waitFor();
    assert.equal(await page.locator('#shipmentList .load-card').count(),initial);
    assert.equal(await page.locator('#kpiDue').textContent(),balance);
    await retry.click();
    await ready();
  }
  console.log('✓ A transient failure recovers. Missing data and a truncated response never erase the last shipment list or balance.');

  await page.evaluate(()=>{location.hash='settings';});
  const name=page.locator('#profName');
  await page.locator('#profileFold > summary').click();
  await name.fill('Unsaved draft');
  const before=reads;
  await online(false);
  assert.equal(await page.locator('#toast[data-source=refresh]').isVisible(),false,'no conflicting refresh message');
  for(const [lang,width,label] of [['ckb',375,'ئینتەرنێت پچڕاوە'],['ar',390,'انقطع الاتصال'],['en',320,'Offline.']]){
    await page.setViewportSize({width,height:812});
    await setSiteLanguage(page,lang);
    await alert.getByText(label,{exact:false}).first().waitFor();
    await photo(lang);
  }
  assert.equal(reads,before);
  await online(true);
  await online(true);
  await ready();
  assert.equal(reads,before+1,'coalesce repeated reconnect events');
  assert.equal(await name.inputValue(),'Unsaved draft');
  assert.deepEqual(writes,[]);
  console.log('✓ Reconnection preserves an unsaved form, including through three languages. One GET and no submission.');

  loseConfirmation=true;
  await page.locator('#profileForm button[type=submit]').click();
  await page.locator('#profileMsg.is-error').filter({hasText:'Check the status'}).waitFor();
  await refresh();
  await ready();
  assert.equal(await name.inputValue(),'Unsaved draft');
  assert.deepEqual(writes.splice(0),['update_profile']);
  console.log('✓ A cut-off success response cannot falsely confirm a write, discard the draft or repeat the submission.');

  next='hang';
  const pending=page.waitForRequest(req=>req.method()==='GET' && req.url().includes('/functions/v1/customer-self'));
  await refresh();
  await pending;
  await name.fill('Confirmed profile');
  await page.locator('#profileForm button[type=submit]').click();
  await page.waitForFunction(()=>document.querySelector('#sideName').textContent==='Confirmed profile');
  release();
  await readDone();
  assert.deepEqual(writes,['update_profile']);
  assert.equal(await name.inputValue(),'Confirmed profile');
  console.log('✓ A confirmed save supersedes the earlier slow read. The original response cannot overwrite it.');

  const beforeHang=reads;
  next='hang';
  await refresh();
  await retry.waitFor({timeout:19000});
  assert.equal(reads,beforeHang+1);
  await readDone();
  release();
  await retry.click();
  await ready();
  assert.equal(await name.inputValue(),'Confirmed profile');
  assert.equal(reads,beforeHang+2);
  next='rate';
  await refresh();
  await retry.waitFor();
  await page.waitForTimeout(2900);
  assert.equal(reads,beforeHang+3,'no automatic retry after a rate limit');
  assert.deepEqual(writes,['update_profile']);
  console.log('✓ A stalled read times out. A late result is ignored and rate-limited reads are not automatically repeated.');

  await name.fill('Private edit');
  next='blocked';
  await retry.click();
  await alert.locator('a').waitFor();
  await online(false);await online(true);
  await page.waitForTimeout(480);
  assert.equal(reads,beforeHang+4);
  assert.equal(await retry.count(),0);
  assert.equal(await page.locator('#shipmentList .load-card').count(),0);
  assert.notEqual(await name.inputValue(),'Confirmed profile');
  assert.notEqual(await name.inputValue(),'Private edit');
  assert.ok(await alert.locator('a').isVisible());
  assert.deepEqual(writes,['update_profile']);
  assert.deepEqual(errors,[]);
  console.log('✓ A blocked account loses private data. A network event cannot override the access decision.');
  await context.close();
} finally {await browser.close();}
