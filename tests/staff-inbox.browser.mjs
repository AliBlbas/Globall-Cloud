// Exercise both sources on the shipped staff page. Nothing leaves the mock client.
import assert from 'node:assert/strict';
import { cargoLoadsMock, staffProfile } from './harness/mock-supabase.mjs';
import { launchStaffBrowser, staffPage, setSiteLanguage } from './harness/staff-page.mjs';
const browser=await launchStaffBrowser();
const id=i=>'abababab-0000-4000-8000-'+String(i).padStart(12,'0');
const alerts=Array.from({length:13},(_,i)=>({id:id(i+1),title:'Staff example '+(i+1),body:'Example shipment',unread:i<11,created_at:new Date(Date.now()-i*1200).toISOString()}));
const people=Array.from({length:2053},(_,i)=>({id:id(i+30),gc_code:'GC-'+(2000+i),name:'Person '+i,phone:i===2052?'':'0123456',phone2:i===2048?'5551003939':'',is_active:true,created_at:'2026-11-01'}));
people[1].auth_user_id=id(9932);
// Old counters intentionally disagree. Only the directory ID may link a
// customer to the operational register, even when names are identical.
Object.assign(people[0],{name:'Test Contact',shipment_count:41,outstanding_amount:999});
Object.assign(people[1],{name:'Test Contact',shipment_count:16,outstanding_amount:333});
const loadId='7a1f0000-0000-4000-8000-000000000053';
const snapshot={
  ok:true,loads:[{id:loadId,load_code:'53',origin:'dubai',mode:'land',status:'arrived',shipped_at:'2026-12-08T20:05:00Z'}],
  activity:[{directory_customer_id:people[0].id,gc_code:people[0].gc_code,count:1,recent:[loadId]}],
  balances:[
    {directory_customer_id:people[0].id,due_usd:3.25,unpriced_lines:1},
    {directory_customer_id:people[1].id,due_usd:-1.5,unpriced_lines:0}
  ]
};
let profileMode='full';
const opens=[];
function cargo(url,request){
  const view=url.searchParams.get('view');
  if(view==='customer_activity') {
    if(profileMode==='broken')return {...snapshot,loads:[]};
    if(profileMode==='partial')return {...snapshot,balances:null};
    return snapshot;
  }
  if(view==='load')opens.push(url.searchParams.get('id'));
  if(view==='account'){
    const key=url.searchParams.get('key');
    opens.push(key);
    return {ok:true,customer:{key,gc_code:people[1].gc_code,name:people[1].name},
      balance:{lines:0,unpriced_lines:0,billed_usd:0,paid_usd:1.5,due_usd:-1.5,payments:1},
      lines:[],payments:[{id:'credit',received_on:'2026-12-15',amount:1.5,currency:'USD',amount_usd:1.5,method:'transfer'}],
      fx_iqd_per_usd:1680};
  }
  return cargoLoadsMock(url,request);
}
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
   'fn:operations-v4/':ops,'fn:account-admin/':account,'fn:cargo-loads':cargo,
   'fn:warehouse-receiving/':()=>({items:missing?null:[]})
 }});
 page.setDefaultTimeout(16000);
 const first=page.locator('.gc-followup-action[data-focus-alert="'+id(1)+'"]');
 const bell=page.locator('#alertsBadge');
 await page.locator('.ws-notice').click();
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
 assert.ok(await page.locator('.table-wrap:has(#customerRows)').evaluate(el=>el.scrollWidth<=el.clientWidth+2));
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
 const fits=async width=>{
   await page.setViewportSize({width,height:844});
   await page.evaluate(async()=>{
     await document.fonts.ready;
     await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
   });
   const bad=await page.evaluate(()=>{
     const table=document.querySelector('.customer-control-table');
     const wrap=table.closest('.table-wrap');
     const failures=[];
     if(wrap.scrollWidth>wrap.clientWidth+2) failures.push('table '+wrap.scrollWidth+'/'+wrap.clientWidth);
     if(document.documentElement.scrollWidth>innerWidth+1) failures.push('page');
     const row=document.querySelector('#customerRows tr');
     for (const cell of row.querySelectorAll('td,button')) {
       if(!cell.offsetWidth) continue;
       const rect=cell.getBoundingClientRect();
       if(rect.left < -1 || rect.right>innerWidth+1 || cell.scrollWidth>cell.clientWidth+2) failures.push((cell.dataset.label||cell.textContent.slice(0,12))+' '+cell.scrollWidth+'/'+cell.clientWidth+' at '+rect.left);
     }
     return failures;
   });
   assert.deepEqual(bad,[],width+'px hidden customer fields: '+bad);
 };
 const directory=()=>page.evaluate(()=>window.gcStaffLoadTab('customers'));
 const hasLoads=()=>page.waitForFunction(()=>!document.querySelector('#customerStatusFilter [value="with-loads"]')?.disabled &&
   document.querySelector('#customerRows [data-customer-loads]')?.textContent==='1');
 for (const width of [320,375,390,430,768,820,900,901,1024,1280,1366,1439,1440,1600,320]) await fits(width);
 await page.selectOption('#customerStatusFilter','with-loads');
 assert.equal(await table.count(),1);
 assert.match(await table.first().textContent(),/GC-2000/);
 assert.equal(await table.locator('[data-customer-loads]').innerText(),'1');
 assert.match(await table.locator('[data-customer-due]').innerText(),/3\.25/);
 assert.doesNotMatch(await table.first().innerText(),/999\.00/);
 await table.locator('[data-customer]').click();
 await page.locator('[data-profile-load]').waitFor();
 assert.equal(await page.locator('[data-profile-count]').textContent(),'1');
 assert.match(await page.locator('[data-profile-due]').textContent(),/3\.25.*Pricing pending/);
 assert.match(await page.locator('[data-profile-load]').textContent(),/53.*Arrived in Erbil/s);
 assert.ok(await page.evaluate(()=>{
   const node=document.querySelector('#gcModal .gc-modal-body');
   return node.scrollWidth<=node.clientWidth+1;
 }));
 await page.locator('[data-profile-load]').click();
 await page.locator('#view [data-back]').first().waitFor();
 assert.deepEqual(opens,[loadId]);
 await page.locator('#view [data-back]').first().click();
 await hasLoads();
 await search.fill('GC-2001');
 await table.locator('[data-customer]').click();
 await page.locator('[data-profile-balance]').waitFor();
 assert.equal(await page.locator('[data-profile-count]').textContent(),'0');
 assert.equal(await page.locator('[data-profile-load]').count(),0);
 assert.match(await page.locator('[data-profile-due]').innerText(),/1\.50/);
 assert.doesNotMatch(await page.locator('[data-profile-due]').innerText(),/3\.25/);
 await page.locator('[data-profile-balance]').click();
 await page.locator('.gco-account-totals').waitFor();
 assert.deepEqual(opens,[loadId,people[1].id]);
 profileMode='broken';
 await directory();
 await page.locator('[data-directory-activity] [data-activity-retry]').waitFor();
 assert.equal(await table.first().locator('[data-customer-loads]').textContent(),'—');
 assert.equal(await table.first().locator('[data-customer-due]').textContent(),'—');
 profileMode='partial';
 await page.locator('[data-directory-activity] [data-activity-retry]').click();
 await hasLoads();
 assert.equal(await table.first().locator('[data-customer-due]').textContent(),'—');
 profileMode='full';
 await page.locator('[data-directory-activity] [data-activity-retry]').click();
 await page.waitForFunction(()=>document.querySelector('#customerRows [data-customer-due]')?.textContent.includes('3.25'));
 assert.deepEqual(errors,[]);
 await context.close();

 let emptyHistory=false;
 const field=await staffPage(browser,{tab:'customers',width:390,overrides:{
   'fn:staff-auth-verify':{authorized:true,staff:{...staffProfile(),role:'warehouse_erbil'}},
   'fn:operations-v4/':(url,request)=>emptyHistory?{items:[]}:ops(url,request),'fn:cargo-loads':cargo
 }});
 const fp=field.page;
 await fp.locator('#customerRows [data-customer]').first().click();
 await fp.locator('[data-profile-load]').waitFor();
 assert.equal(await fp.locator('[data-customer-due],[data-profile-due],[data-full-accounts],[data-profile-balance]').count(),0);
 assert.doesNotMatch(await fp.locator('#gcModal').innerText(),/3\.25|999\.00/);
 emptyHistory=true;
 await fp.locator('#gcModal .modal-head [data-close]').click();
 await fp.evaluate(()=>window.gcStaffLoadTab('customers'));
 await fp.locator('[data-branch-loads]').waitFor();
 assert.equal(await fp.locator('[data-shipment-ref]').count(),1);
 assert.match(await fp.locator('[data-shipment-ref]').innerText(),/GC-2000/);
 assert.equal(await fp.locator('[data-customer],[data-customer-bind],[data-customer-delete],[data-customer-edit],[data-customer-code],[data-customer-phone]').count(),0);
 await fp.locator('#customerSearch').fill('GC ۲۰۰۰');
 await fp.locator('[data-branch-loads]').click();
 await fp.locator('[data-profile-load]').waitFor();
 assert.doesNotMatch(await fp.locator('#gcModal').innerText(),/Test Contact|3\.25|999\.00|0123456|example\.com/);
 assert.equal(await fp.locator('#customerQRBtn,[data-profile-balance],#gcModal .gc-customer-console-link').count(),0);
 assert.deepEqual(field.errors,[]);
 await field.context.close();
 console.log('Staff inbox, badges, three languages, 2053 contacts, distinct loads, same-name profiles, exact account access, retry and finance visibility passed.');
}finally{await browser.close()}
