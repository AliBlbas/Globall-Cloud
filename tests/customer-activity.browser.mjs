import assert from 'node:assert/strict';
import {launchStaffBrowser,staffPage} from './harness/staff-page.mjs';
import {customerPayload,seedSession,installMocks} from './harness/mock-supabase.mjs';
const browser=await launchStaffBrowser(),baseURL=new URL(process.env.GC_SITE_URL||'http://127.0.0.1:8798').origin;
const sample=customerPayload(),item=sample.shipments[0].id,ref='TEST-4567',at='2026-12-16T21:40:00.000Z';
const delivered={kind:'delivered',source:'shipment',item,reference:ref,at};
const writes=[];
const mock=(_,req)=>{
 if(req.method()==='GET')return {ok:true,count:0};
 const {action,data:d}=req.postDataJSON(),ok=true;
 if(action==='my_activity'){
   const money={kind:'payment',source:'money',amount:14500,currency:'IQD',reference:'TEST-123456789',day:'2026-12-14'};
   if(d.item)assert.equal(d.item,item);
   return {ok,tab:d.tab,page:d.page||0,more:d.tab==='money'&&!d.page,rows:d.tab==='cases'?[]:d.tab==='money'?[money]:d.item?[delivered]:[money,delivered]};
 }
 if(action==='give_rating'){writes.push(d);delivered.score=d.score;return {ok,saved:d.key}}
 if(action==='rating_queue'){
  const isOpen=writes.length===1;
  return {ok,view:d.view||'open',meta:{average:2,total:1,pending:+isOpen,low:+isOpen},page:0,
    rows:isOpen?[{id:item,score:2,source:'shipment',gc_code:'GC-340',reference:ref,created_at:at,comment:writes[0].comment}]:[]};
 }
 if(action==='review_rating'){writes.push(d);return {ok,saved:d.key}}
 return {ok,rows:[]};
};
const fit=async p=>assert.deepEqual(await p.locator('.gc-care,.cr-content,.cr-card,.cr-row,.care-actions,.gb-body,.gb-sheet,.gb-form').evaluateAll(els=>
  els.filter(x=>x.clientWidth>0&&x.scrollWidth>x.clientWidth+2).map(x=>[x.className,x.scrollWidth,x.clientWidth])),[]);
try{
 const context=await browser.newContext({baseURL,viewport:{width:390,height:830},hasTouch:true,isMobile:true,serviceWorkers:'block',reducedMotion:'reduce',timezoneId:'America/Los_Angeles'});
 await context.route('**/*',route=>route.request().method()==='GET'&&new URL(route.request().url()).origin===baseURL?route.continue():route.abort());
 await context.routeWebSocket('**/*',()=>{});
 await seedSession(context,'customer');
 const p=await context.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(12000);
 await installMocks(p,{role:'customer',overrides:{'fn:business-controls':mock}});
 await p.goto('/#messages');
 await p.locator('[data-view="messages"] [data-care-slot] [data-open-care="activity"]').click();
 const dlg=p.locator('dialog.gc-care[open]'),q=s=>dlg.locator(s);
 await q('[data-give-score]').waitFor();await p.evaluate(()=>window.GCLocale.set('en'));
 assert.match(await dlg.innerText(),/17\/12\/2026.*00:40/);
 assert.match(await dlg.innerText(),/14,500 IQD/);
 await q('[data-activity-tab=money]').click();await q('[data-page="1"]').click();await q('[data-page="0"]').waitFor();
 await q('[data-activity-tab=ratings]').click();await q('[data-give-score]').click();
 await q('[name=score]').selectOption('2');const msg='Check delivery <img src=x onerror=alert(1)>';
 await q('[name=comment]').fill(msg);
 for(const [language,width] of [['ckb',390],['ar',320],['en',760]]){
   await p.setViewportSize({width,height:830});await p.evaluate(l=>window.GCLocale.set(l),language);
   assert.equal(await q('[name=comment]').inputValue(),msg);assert.equal(await q('[name=score]').inputValue(),'2');await fit(p);
 }
 await q('[data-score-editor] [type=submit]').click();await q('.cr-ok').waitFor();
 assert.equal(writes.length,1);assert.equal(writes[0].item,item);assert.equal(writes[0].score,2);assert.match(await dlg.innerText(),/2 · Poor/);
 await q('[data-close-care]').click();
 await p.evaluate(()=>{location.hash='shipments';});await p.locator('#shipmentList [data-load="shipment/'+item+'"] .load-open').click();
 await p.locator('#loadBody [data-open-care=activity]').click();await q('[data-activity-reload]').waitFor();
 assert.equal(await q('[data-give-score]').count(),0);assert.equal(await q('[data-activity-tab=money]').count(),0);assert.deepEqual(errors,[]);
 await context.close();
 const staff=await staffPage(browser,{tab:'alerts',width:320,overrides:{'fn:business-controls':mock}});
 staff.page.setDefaultTimeout(11000);
 await staff.page.locator('[data-tool="feedback"]').first().click();
 const review=staff.page.locator('dialog[data-work=feedback]');
 await review.locator('[data-ratings=low]').click();await review.locator('form[data-review]').waitFor();
 await fit(staff.page);assert.equal(await review.locator('img').count(),0);assert.match(await review.innerText(),/Check delivery <img/);
 await review.locator('[name=note]').fill('Follow up via support');
 await staff.page.evaluate(()=>window.GCLocale.set('ar'));await fit(staff.page);
 await review.locator('button[type=submit]').click();await review.locator('.gb-success').waitFor();
 assert.equal(writes.length,2);assert.equal(writes[1].rating,item);assert.equal(writes[1].note,'Follow up via support');
 assert.deepEqual(staff.errors,[]);await staff.context.close();
 console.log('✓ Private account and item history, Erbil time, three languages, retained rating, escaped comments and manager review');
}finally{await browser.close()}
