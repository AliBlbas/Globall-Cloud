// Exercise both sources on the shipped staff page. Nothing leaves the mock client.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage, setSiteLanguage } from './harness/staff-page.mjs';
const browser=await launchStaffBrowser();
const id=i=>'abababab-0000-4000-8000-'+String(i).padStart(12,'0');
const alerts=Array.from({length:13},(_,i)=>({id:id(i+1),title:'Staff example '+(i+1),body:'Example shipment',unread:i<11,created_at:new Date(Date.now()-i*1200).toISOString()}));
const people=Array.from({length:2053},(_,i)=>({id:id(i+30),gc_code:'GC-'+(2000+i),name:'Person '+i,phone:i===2052?'':'0123456',phone2:i===2048?'5551003939':'',is_active:true,created_at:'2026-11-01'}));
people[1].auth_user_id=id(9932);
let missing=false, down=false, ambiguous=false;
const posts=[];
function ops(url,request){
  if(request.method()==='POST'){
    const payload=request.postDataJSON();posts.push(payload);
    const item=alerts.find(a=>a.id===payload.data.id);
    if(!item)return {error:'unavailable'};
    item.unread=false;
    return ambiguous?{ok:true}:{ok:true,id:item.id};
  }
  const arg=url.searchParams;
  if(arg.get('kind')==='customers')return {items:people};
  if(arg.get('kind')!=='alerts')return {items:[]};
  if(down)return {items:null};
  const before=arg.get('before'),filter=arg.get('inbox');
  const entries=alerts.slice(before?alerts.findIndex(x=>x.id===before)+1:0).filter(a=>a.unread||filter==='all');
  return {items:entries.slice(0,8),filter,before,total:alerts.length,unread:alerts.filter(x=>x.unread).length,more:entries.length>8};
}
const personal={id:id(3456),title:'Private example',body:'For this member',created_at:new Date().toISOString()};
const account=(url,request)=>{
  if(url.searchParams.get('kind')==='notification')return {items:[personal]};
  if(request.method()==='POST'&&request.postDataJSON()?.kind==='notification'){
    const payload=request.postDataJSON();
    posts.push(payload);personal.read_at=new Date().toISOString();return {notification:personal};
  }
  return {items:[]};
};
try {
 const {page,context,errors}=await staffPage(browser,{tab:'overview',width:390,overrides:{
   'fn:operations-v4/':ops,'fn:account-admin/':account,
   'fn:warehouse-receiving/':()=>({items:missing?null:[]})
 }});
 page.setDefaultTimeout(16000);
 const first=page.locator('.gc-followup-action[data-focus-alert="'+id(1)+'"]');
 const bell=page.locator('#alertsBadge');
 await first.waitFor();
 assert.equal(await bell.textContent(),'11');
 await first.click();
 const inbox=page.locator('#gcStaffInbox');
 const rows=inbox.locator('article');
 const ready=()=>page.locator('#gcStaffInbox[aria-busy=false] [data-staff-filter="unread"]').waitFor();
 const click=key=>inbox.locator('[data-staff-go="'+key+'"]').click();
 const choose=key=>inbox.locator('[data-staff-filter="'+key+'"]').click();
 await ready();
 await page.locator('#gcDubaiAlertSearch').waitFor();
 assert.match(await rows.first().innerText(),/Staff example 1/);
 assert.equal(await rows.count(),8);
 assert.equal(await page.locator('.gc-live-wh-metric strong').first().innerText(),'0');
 assert.equal(await bell.textContent(),'11','Dubai receipts have a separate count');
 assert.equal(posts.length,0);
 for (const [lang,width] of [['ckb',320],['en',1280],['ar',390]]) {
   await page.setViewportSize({width,height:844});
   await setSiteLanguage(page,lang);
   await ready();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),lang+' page width');
 }
 await click('more');await ready();
 assert.equal(await rows.count(),3);
 await rows.first().locator('[data-staff-read]').click();await ready();
 assert.equal(posts.length,1);
 assert.equal(posts[0].data.id,id(9));
 assert.equal(await bell.textContent(),'10');
 await click('prev');await ready();
 await choose('all');await ready();
 assert.equal(await rows.count(),8);
 await choose('personal');await ready();
 assert.match(await inbox.innerText(),/Private example/);
 await inbox.locator('[data-staff-read]').click();await ready();
 assert.equal(posts.length,2);
 assert.equal(await inbox.locator('[data-staff-read]').count(),0);
 await choose('unread');await ready();
 ambiguous=true;
 await rows.first().locator('[data-staff-read]').click();await ready();
 assert.equal(posts.length,3);
 assert.ok(await rows.first().locator('[data-staff-read]').isDisabled());
 await click('refresh');await ready();
 assert.equal(posts.length,3,'uncertain acknowledgment never retries itself');
 assert.equal(await bell.textContent(),'9');
 down=true; await click('refresh');await ready();
 assert.ok(await inbox.locator('[role=status]').innerText());
 assert.ok(await page.locator('#gcDubaiAlertSearch').isVisible());
 down=false;missing=true;
 await page.locator('#gcDubaiAlertRefresh').click();await ready();
 await page.locator('#gcDubaiAlertsSlot [data-retry]').waitFor();
 assert.equal(await rows.count(),8,'one failed panel does not erase the other one');
 await page.evaluate(()=>window.gcStaffLoadTab('customers'));
 const table=page.locator('#customerRows tr');
 await page.locator('[data-directory-next]').first().waitFor();
 assert.equal(await table.count(),40);
 await page.locator('[data-directory-next]').first().click();
 assert.match(await table.first().textContent(),/GC-2040/);
 const search=page.locator('#customerSearch');
 await search.fill('GC ٤٠٥٢');
 assert.equal(await table.count(),1);
 assert.match(await table.first().textContent(),/GC-4052/);
 await search.fill('۵۵۵ ۱۰۰ ۳۹۳۹');
 assert.match(await table.first().textContent(),/GC-4048/);
 await search.fill('');
 await page.selectOption('#customerStatusFilter','no-phone');
 assert.equal(await table.count(),1);
 assert.match(await table.first().textContent(),/GC-4052/);
 await page.selectOption('#customerStatusFilter','contact-unlinked');
 assert.equal(await table.count(),40);
 assert.ok(!(await table.allTextContents()).some(t=>t.includes('GC-2001')));
 await setSiteLanguage(page,'en');
 assert.equal(await page.locator('#customerStatusFilter').inputValue(),'contact-unlinked');
 await page.setViewportSize({width:320,height:800});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 assert.deepEqual(errors,[]);
 console.log('Staff badge equals the staff feed, separate Dubai failures, private alerts, one acknowledgement, three languages, 2053 customers and contact filters passed.');
 await context.close();
}finally{await browser.close()}
