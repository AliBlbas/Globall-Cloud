// Signed-in customer delivery preferences and contextual invitations. All sessions, responses and saves are synthetic.
import assert from 'node:assert/strict';
import {launchStaffBrowser, onlySiteGet, setSiteLanguage} from './harness/staff-page.mjs';
import {customerPayload, seedSession, installMocks} from './harness/mock-supabase.mjs';

const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const browser = await launchStaffBrowser();
const data = customerPayload();
const [china,origin,arrived] = data.cargo_lines;
const held={...china,erbil_choice:'hold'}, next={...arrived,id:'next'};
const carrier={state:'carrier',carrier:'Test Express',tracking:'TRACK-9876123',sent:'2026-12-21T04:00:00Z'};
const sent={...arrived,id:'sent',load_code:'222',load_id:'LE',erbil_choice:'forward',local_delivery:carrier};
// Enough loads for the search field to appear.
const waiting=[1,2,3].map(n=>({...origin,id:'waiting'+n,load_id:'W'+n,load_code:'W-'+n}));
data.cargo_lines=[next,held,sent,...waiting];
data.notification_preferences={in_app_enabled:true};
data.profile.phone='07500000001';
const errors=[], requests=[], orders=[];
const prefs={version:'new',addresses:{},enabled:false};
const sample='Test Road 27 <b>North</b>';
const token='a'.repeat(64);
function respond(_,req){
  if(req.method()!=='POST')return data;
  const {action,data:d}=req.postDataJSON();
  if(action==='delivery_preferences'){
    if(d.customer!==data.profile.id)errors.push('customer');
    const v=d.value;
    requests.push(v);
    if(!v)return {ok:true,preferences:prefs};
    if(v.op==='dismiss'){
      if(v.token!==token)errors.push('token');
      data.erbil_notice=null;
      return {ok:true,preferences:{dismissed:true}};
    }
    if(v.op==='pick')return {ok:true,preferences:{place:prefs.addresses[v.slot]}};
    if(v.version!==prefs.version)errors.push('stale version');
    if(v.op==='save')prefs.addresses[v.slot]={city:v.city,address:v.address};
    if(v.op==='remove')delete prefs.addresses[v.slot];
    if(v.op==='notice'){
      prefs.enabled=v.enabled;
      data.erbil_notice=v.enabled?{item:next.id,held:3,new:4,unit:'parcels',token}:null;
    }
    prefs.version=String(requests.length);
    return {ok:true,preferences:prefs};
  }
  if(action==='erbil_choice'){
    const row=data.cargo_lines.find(l=>l.id===d.item);
    return {ok:true,available:true,ready:true,item:d.item,goods:row.item_type,lines:1,code:row.load_code,
      version:token,scanned:4,expected:4,assigned:false,saved_slots:Object.keys(prefs.addresses),
      current:orders.length?{...orders.at(-1).value,source:'portal',at:'2026-12-21T06:00:00Z'}:null,
      held:orders.length?[]:[{code:held.load_code,goods:held.item_type,lines:1}]};
  }
  if(action==='erbil_request'){
    orders.push(d);
    for(const row of [held,next])row.erbil_choice=d.value.mode;
    data.erbil_notice=null;
    return {ok:true,saved:d.key,items:[held.id,next.id]};
  }
  return {ok:true};
}
try {
  const context = await browser.newContext({baseURL,viewport:{width:390,height:844},isMobile:true,hasTouch:true,
    reducedMotion:'reduce',serviceWorkers:'block',timezoneId:'Asia/Baghdad'});
  await context.route('**/*',onlySiteGet(baseURL));
  await context.routeWebSocket('**/*',()=>{});
  await seedSession(context,'customer');
  const page = await context.newPage();
  page.setDefaultTimeout(11000);
  page.on('pageerror',e=>errors.push(e.message));
  const q = sel=>page.locator(sel);
  const click = sel=>q(sel).click();
  const field = name=>q('[data-gce-form] [name="'+name+'"]');
  const turn = async name=>{
    await page.evaluate(tab=>{location.hash=tab;},name);
    await q('[data-view="'+name+'"]:visible').waitFor();
  };

  const shot=async label=>{
    if(process.env.GC_SHOTS)await page.screenshot({path:process.env.GC_SHOTS+'/customer-'+label+'.png',animations:'disabled'});
  };
  const noSpill=async()=>{
    const over=await page.evaluate(()=>[...document.querySelectorAll('#deliveryBook,.gce-place-list,.erbil-invite,.gc-erbil,.local-leg,.load-card')]
      .filter(el=>el.clientWidth>0 && el.scrollWidth>el.clientWidth+2).map(el=>el.className));
    assert.deepEqual(over,[]);
  };
  const safe=async()=>assert.ok(!await page.evaluate(text=>JSON.stringify([localStorage,sessionStorage,location.href]).includes(text),sample));
  const waitSlot=async(slot,exists=true)=>page.waitForFunction(({slot,exists})=>{
    const element=document.querySelector('[data-address-slot="'+slot+'"] span');
    return element&&(!element.innerText.includes('＋'))===exists&&!document.querySelector('#deliveryBook form');
  },{slot,exists});
  const waitNotice=async visible=>page.waitForFunction(b=>!!document.querySelector('.erbil-invite')===b,visible);
  await installMocks(page,{role:'customer',overrides:{'fn:customer-self':respond}});
  await page.goto('/#overview');
  await q('#homeLoads [data-erbil-open=next]').waitFor();
  await turn('settings');
  assert.equal(requests.length,0,'no automatic book fetch on login or entering Settings');
  assert.equal(await q('.erbil-invite').count(),0,'alerts default off');
  await click('#deliverySettings > summary');
  await q('[data-address-slot=home]').waitFor();
  assert.deepEqual(requests,[null]);
  await click('[data-address-slot=home]');
  await q('#deliveryBook select').selectOption('السليمانية');
  await q('#deliveryBook [name=address]').fill(sample);
  for(const [lang,width,place] of [['en',960,'Home'],['ar',320,'المنزل'],['ckb',390,'ماڵ']]){
    await page.setViewportSize({width,height:844});
    await setSiteLanguage(page,lang);
    await page.waitForFunction(p=>document.querySelector('[data-address-slot=home] strong')?.textContent===p,place);
    assert.equal(await q('#deliveryBook [name=address]').inputValue(),sample);
    assert.equal(await q('#deliveryBook select').inputValue(),'السليمانية');
    await q('[data-address-slot=home]').evaluate(el=>el.scrollIntoView({block:'center'}));
    await noSpill();
    await shot(lang+'-addresses');
  }
  await click('#deliveryBook [type=submit]');
  await waitSlot('home');
  assert.deepEqual(prefs.addresses.home,{city:'السليمانية',address:sample});
  await click('[data-address-slot=shop]');
  await q('#deliveryBook select').selectOption('other');
  await q('#deliveryBook [name=other]').fill('Town 81');
  await q('#deliveryBook [name=address]').fill('Example street');
  await click('#deliveryBook [type=submit]');
  await waitSlot('shop');
  await click('[data-address-slot=shop]');
  await click('[data-address-remove]');
  assert.ok(prefs.addresses.shop,'remove needs a second tap');
  await click('[data-address-remove]');
  await waitSlot('shop',false);
  assert.deepEqual(Object.keys(prefs.addresses),['home']);
  await click('[data-combine-notify]');
  await waitNotice(true);
  await turn('overview');
  assert.equal(await q('#deliveryBook').textContent(),'');
  assert.equal(await q('#deliveryBook input').count(),0);
  await safe();
  for(const [lang,width,label] of [['ckb',390,'پارسێل'],['ar',320,'طرد'],['en',1150,'parcels']]){
    await page.setViewportSize({width,height:844});
    await setSiteLanguage(page,lang);
    await page.waitForFunction(s=>document.querySelector('.erbil-invite')?.innerText.includes(s),label);
    const desc=await q('.erbil-invite p').first().innerText();
    assert.match(desc,/3.*4.*7/s);
    await q('.erbil-invite').evaluate(el=>el.scrollIntoView({block:'center'}));
    await noSpill();
    await shot(lang+'-notice');
  }
  await click('[data-erbil-dismiss]');
  await waitNotice(false);
  assert.equal(orders.length,0);
  await turn('settings');await click('#deliverySettings > summary');
  await click('[data-combine-notify]');
  await page.waitForFunction(()=>document.querySelector('[data-combine-notify]:not(:checked):enabled'));
  await click('[data-combine-notify]');
  await waitNotice(true);
  await turn('overview');
  await page.setViewportSize({width:390,height:844});
  assert.equal(await q('[data-erbil-open=next]').count(),1,'the notice stands for the card of the same load');
  await click('.erbil-invite [data-erbil-open]');
  await q('#loadBody [value=forward]').check();
  assert.equal(await field('address').inputValue(),'');
  assert.ok(!requests.some(v=>v?.op==='pick'));
  await q('[data-gce-pick=home]').evaluate(el=>el.scrollIntoView({block:'center'}));
  await noSpill();await shot('shortcut');
  let resume,entered;
  const paused=new Promise(r=>resume=r), ready=new Promise(r=>entered=r);
  const path='**/functions/v1/customer-self*', delay=async route=>{
    if(route.request().method()==='POST'&&route.request().postDataJSON().data?.value?.op==='pick'){entered();await paused;}
    return route.fallback();
  };
  await page.route(path,delay);
  await click('[data-gce-pick=home]');await ready;
  await field('address').fill('Typed before response');
  resume();
  await page.waitForFunction(()=>document.querySelector('[data-gce-pick=home]').textContent==='Home');
  await page.unroute(path,delay);
  assert.equal(await field('address').inputValue(),'Typed before response');
  await field('address').fill('');
  await click('[data-gce-pick=home]');
  await page.waitForFunction(s=>document.querySelector('[data-gce-form] [name=address]').value===s,sample);
  assert.equal(await field('city').inputValue(),'السليمانية');
  assert.equal(await field('recipient').inputValue(),'');
  assert.equal(await field('pays').isChecked(),false);
  assert.equal(await field('combine').isChecked(),false);
  assert.equal(orders.length,0);
  await click('[data-gce-self]');await field('combine').check();await field('pays').check();
  await click('#loadBody [data-gce-form] [type=submit]');
  await q('#loadBody [data-state=forward]').waitFor();
  assert.equal(orders.length,1);assert.equal(orders[0].value.combine,true);
  assert.equal(orders[0].value.address,sample);
  assert.equal(await q('#loadBody .gce-current b:text("North")').count(),0);
  await waitNotice(false);
  await turn('shipments');
  assert.equal(await q('[data-gce-form], .gce-current').count(),0,'the address leaves the page with the panel');
  await q('#shipmentSearch').fill('TRACK9876123');
  await page.waitForFunction(()=>document.querySelectorAll('#shipmentList .load-card').length===1);
  assert.match(await q('#shipmentList .load-card').innerText(),/Test Express.*TRACK-9876123/s);
  await noSpill();
  await click('#shipmentList .load-open');
  await q('[data-view=load]:visible').waitFor();
  assert.match(await q('#loadBody .local-leg').first().innerText(),/Test Express.*TRACK-9876123/s);
  assert.equal(await q('#loadBody [data-onward]').getAttribute('data-choice'),'carrier');
  await noSpill();await safe();await shot('tracking');
  await turn('settings');await click('#deliverySettings > summary');await click('[data-address-slot=home]');
  await q('#deliveryBook form').waitFor();
  await page.route(path,route=>route.request().method()==='GET'?route.fulfill({status:403,json:{error:'Blocked'},
    headers:{'Access-Control-Allow-Origin':'*'}}):route.fallback());
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await q('#accountAlert').waitFor();
  assert.equal(await q('#deliveryBook').textContent(),'');await safe();
  assert.deepEqual(errors,[]);
  console.log('Trilingual saved addresses, explicit use, privacy, opt-in, dismissal, 3+4, consent, slow responses and local tracking passed.');
} finally {await browser.close();}
