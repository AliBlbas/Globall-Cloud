import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage, onlySiteGet, setSiteLanguage } from './harness/staff-page.mjs';
import { customerPayload,seedSession,installMocks,staffProfile } from './harness/mock-supabase.mjs';

const browser=await launchStaffBrowser();
const baseURL=new URL(process.env.GC_SITE_URL||'http://127.0.0.1:8798').origin;
const data=customerPayload();
const now='2026-12-18T08:15:00Z';
const sid=data.shipments[0].id,sid2=data.shipments[1].id;
const mock={
  id:'456789ab-2222-4333-8444-555555555555',case_no:'CS-ABC123DEF456',reference:'GC-2026-4F7A21C9',
  source:'shipment',item_id:sid,status:'opened',kind:'short',revision:1,created_at:now,updated_at:now,
};
const changes=[],writes=[];
const out=(staff=false)=>(url,req)=>{
  if(req.method()==='GET')return {ok:true,count:1};
  const {action,data:x}=req.postDataJSON(),ok=true;
  if(action==='arrivals')return {ok,page:0,more:false,rows:[
    {source:'shipment',item_id:sid,eta_day:'2026-12-16',reason:'customs',days_left:-2},
    {source:'shipment',item_id:sid2,eta_day:'2026-12-18',days_left:0},
    {source:'cargo',item_id:'cl1',eta_day:'2026-12-23',days_left:5,reason:'weather'},
    {source:'cargo',item_id:'cl3',eta_day:'2026-12-21',days_left:3},
  ]};
  const record=staff?{...mock,customer:{gc_code:'GC-1005'}}:{...mock};
  if(action==='cases')return {ok,rows:[record],page:0,more:false};
  if(action==='case_thread')return {ok,record,rows:changes,page:0,more:false};
  if(['new_case','case_update','case_reply'].includes(action)){
    writes.push({action,...x});
    if(action==='new_case')mock.id=x.key;
    else {mock.status=x.status;mock.revision++;}
    changes.push({revision:mock.revision,status:mock.status,message:x.message,created_at:now,sender:staff?'staff':'customer'});
    return {ok,id:mock.id,saved:x.key};
  }
  return {ok:false};
};
const shot=async(page,name)=>{if(process.env.GC_SHOTS)await page.screenshot({path:process.env.GC_SHOTS+'/care-'+name+'.png'});};
const fit=async page=>{
  const issues=await page.locator('html,.gc-care,.cr-content,.cr-card,.cr-item,.cr-row,.cr-search,.gc-arrival,.care-actions').evaluateAll(els=>els
    .filter(x=>x.clientWidth>0 && x.scrollWidth>x.clientWidth+3).map(x=>[x.className||x.tagName,x.scrollWidth,x.clientWidth]));
  assert.deepEqual(issues,[]);
};
const lang=setSiteLanguage;
try{
 const context=await browser.newContext({baseURL,viewport:{width:375,height:812},hasTouch:true,isMobile:true,serviceWorkers:'block',reducedMotion:'reduce',timezoneId:'America/Los_Angeles'});
 await context.route('**/*',onlySiteGet(baseURL));
 await context.routeWebSocket('**/*',()=>{});
 await seedSession(context,'customer');
 const p=await context.newPage();
 p.setDefaultTimeout(16000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await installMocks(p,{role:'customer',overrides:{'fn:business-controls':out()}});
 await p.goto('/#shipments');
 const modal=p.locator('dialog.gc-care[open]');
 const shipments=p.locator('#shipmentList');
 await shipments.locator('.gc-arrival.is-late').first().waitFor();
 await lang(p,'en');
 assert.match(await shipments.innerText(),/2 days late/);
 assert.match(await shipments.innerText(),/Customs/);
 assert.match(await shipments.innerText(),/Today/);
 assert.match(await shipments.innerText(),/5 days left/);
 assert.match(await shipments.innerText(),/Expected arrival 16 December 2026/,'the same calendar day in every time zone');
 assert.equal(await shipments.locator('[data-load="load/L53"] [data-arrival]').count(),0,'no arrival date for goods that are in Erbil or delivered');
 await p.waitForFunction(()=>document.getElementById('sidebar').getBoundingClientRect().right<=1 || document.getElementById('sidebar').getBoundingClientRect().left>=innerWidth-1);
 await shot(p,'travel');
 await shipments.locator('[data-load="shipment/'+sid+'"] .load-open').click();
 await p.locator('#loadBody [data-open-care=new]').click();
 await modal.locator('select[name=target]').waitFor();
 assert.equal(await modal.locator('select[name=target]').inputValue(),'shipment/'+sid);
 await modal.locator('select[name=kind]').selectOption('short');
 const message='A missing piece <img src=x onerror=alert(1)> '+('abc123'.repeat(24));
 await modal.locator('textarea').fill(message);
 for(const [l,width] of [['ar',320],['ckb',390],['en',768]]){
   await p.setViewportSize({width,height:800});await lang(p,l);
   assert.equal(await modal.getAttribute('dir'),l==='en'?'ltr':'rtl');
   assert.equal(await modal.locator('textarea').inputValue(),message);
   assert.equal(await modal.locator('select[name=kind]').inputValue(),'short');
   await fit(p);await shot(p,l+'-'+width);
 }
 await modal.locator('button[type=submit]').click();
 await modal.locator('.cr-ok').waitFor();
 assert.equal(writes.length,1); assert.equal(writes[0].source,'shipment');assert.equal(writes[0].item_id,sid);
 assert.equal(await modal.locator('img').count(),0);
 assert.equal(await modal.locator('li p').innerText(),message);
 await fit(p);
 await modal.locator('[data-close-care]').click();
 await p.goto('/#messages');
 await p.locator('[data-view=messages] [data-open-care=new]').click();
 await modal.locator('[name=target]').selectOption('unlisted');
 await modal.locator('[name=reference]').fill('JT-ABC123/4');
 assert.equal(await modal.locator('[name=reference]').evaluate(x=>x.validity.valid),true);
 await modal.locator('[name=reference]').fill('<invalid>');
 assert.equal(await modal.locator('[name=reference]').evaluate(x=>x.validity.valid),false);
 await modal.locator('[data-close-care]').click();
 console.log('✓ Time zones, active vs delivered parcels, three languages, manual references, retained drafts, escape handling and one report');
 const s=await staffPage(browser,{tab:'overview',width:390,overrides:{'fn:business-controls':out(true)}});
 s.page.setDefaultTimeout(16000);
 await s.page.locator('[data-ws-space=tools]').click();
 await s.page.locator('[data-open-care=list]').first().click();
 const staff=s.page.locator('dialog.gc-care[open]');
 await staff.locator('[data-case]').click();
 await staff.locator('[data-report-editor]').waitFor();
 assert.match(await staff.innerText(),/GC-1005/);
 assert.equal(await staff.locator('img').count(),0);
 await staff.locator('select[name=status]').selectOption('resolved');
 await staff.locator('textarea').fill('Delivered');
 await lang(s.page,'ar');await fit(s.page);await shot(s.page,'staff');
 await staff.locator('button[type=submit]').click();
 await staff.locator('.cr-ok').waitFor();
 assert.equal(writes[1].action,'case_update');assert.equal(writes[1].revision,1);
 assert.equal(writes[1].status,'resolved');
 assert.deepEqual(s.errors,[]); await s.context.close();
 await p.locator('[data-view=messages] [data-open-care=list]').click();
 await modal.locator('[data-case]').click();
 await modal.locator('select[name=status]').selectOption('closed');
 await modal.locator('button[type=submit]').click();
 await modal.locator('.cr-ok').waitFor();
 assert.equal(writes[2].action,'case_reply');assert.equal(writes[2].revision,2);
 assert.equal(writes[2].status,'closed');
 assert.equal(await modal.locator('textarea').count(),0);
 assert.equal(await modal.locator('li').count(),3);
 assert.deepEqual(errors,[]);
 await context.close();
 const w=await staffPage(browser,{tab:'overview',overrides:{'fn:staff-auth-verify':{authorized:true,staff:{...staffProfile(),role:'warehouse_uae'}}}});
 await w.page.locator('[data-ws-space=tools]').click();
 await w.page.locator('[data-biz=warehouse]').waitFor();
 assert.equal(await w.page.locator('[data-open-care]').count(),0);
 await w.context.close();
 console.log('✓ Manager queue, escaped message and replies, resolution, customer acceptance, closed history, warehouse isolation');
}finally{await browser.close();}
