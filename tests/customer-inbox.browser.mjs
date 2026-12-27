// Run the real customer-self handler and the shipped portal on local data.
// Only static GETs can reach a site. All accounts, writes and receipt photos
// in this test are simulated. See customer-inbox.sql for the real DB checks.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {fixtures} from './support/supabase-client-stub.mjs';
import {linkAssurance} from './support/assurance.mjs';
import {launchStaffBrowser,onlySiteGet,setSiteLanguage} from './harness/staff-page.mjs';
import {customerPayload,installMocks,seedSession} from './harness/mock-supabase.mjs';

const env={SUPABASE_URL:'https://example.invalid',SUPABASE_ANON_KEY:'anon-key',SUPABASE_SERVICE_ROLE_KEY:'service-key'};
let handle;
globalThis.Deno={env:{get:k=>env[k]},serve:fn=>{handle=fn}};
const source=readFileSync(new URL('../supabase/functions/customer-self/index.ts',import.meta.url),'utf8');
const {outputText}=ts.transpileModule(source,{compilerOptions:{target:'ES2022',module:'ES2022'}});
const stub=new URL('./support/supabase-client-stub.mjs',import.meta.url);
const code=linkAssurance(outputText).replace('npm:@supabase/supabase-js@2',stub.href);
assert(!code.includes('npm:'));
await import('data:text/javascript;base64,'+Buffer.from(code+'\n//# sourceURL=customer-inbox-test.mjs').toString('base64'));

const id=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
const customer=id(101),user=id(201),other=id(202),api='gc_customer_inbox_v1';
const account=customerPayload();
account.profile.id=customer;
account.cargo_lines[0].id=id(501);
const now=new Date().toISOString();
const rows=Array.from({length:65},(_,idx)=>{
  const i=65-idx;
  const row={id:id(i),kind:'account',title:'Entry '+i,body:'GC-TEST-'+i,read_at:[21,22].includes(i)?now:null,
    created_at:new Date(Date.now()-86400000*Math.floor(idx/9)).toISOString()};
  if (i===65) Object.assign(row,{kind:'cargo_payment',action_url:'javascript:alert(1)',body:'<img src=x onerror=alert(1)> GC-TEST-65'});
  if (i===64) Object.assign(row,{kind:'cargo_dubai_received',cargo_id:id(501),action_url:'/#cargo'});
  if (i===63) Object.assign(row,{kind:'cargo_archive',archived:true});
  if (i===62) Object.assign(row,{kind:'shipment_status',shipment_id:account.shipments[0].id,action_url:'/#shipmentsSection'});
  if (i>=57 && i<=61) Object.assign(row,{kind:'cargo_delivered',action_url:'/#cargo'});
  if (i===1) Object.assign(row,{kind:'warehouse_received',event_key:'warehouse_received:'+id(401)});
  return row;
});
const messages=structuredClone(rows);
const seen=[], writes=[];
function query({p_user,p_customer,p_mark,p_before,p_filter}) {
  assert.equal(p_user,user);
  assert.equal(p_customer,customer);
  if (p_mark) {
    const at=new Date().toISOString();
    writes.push(p_mark);
    for (const row of messages) if (p_mark.includes(row.id)) row.read_at ??= at;
    return {ids:p_mark,at};
  }
  const starting=p_before?messages.findIndex(r=>r.id===p_before)+1:0;
  const cargo=r=>['shipment_status','warehouse_received','cargo_delivered','cargo_archive','cargo_dubai_received'].includes(r.kind);
  const unread=r=>!r.read_at;
  const matches=messages.slice(starting).filter(p_filter==='unread'?unread:p_filter==='cargo'?cargo:()=>true);
  return {total:messages.length,unread:messages.filter(unread).length,cargo:messages.filter(cargo).length,
    items:structuredClone(matches.slice(0,30)),more:matches.length>30};
}
fixtures.customer_directory=[
  {id:customer,auth_user_id:user,is_active:true,gc_code:'GC-1005'},
  {id:id(102),auth_user_id:other,is_active:true},
  {id:id(103),auth_user_id:id(203),is_active:false}
];
fixtures.warehouse_receipts=[
  {id:id(401),directory_customer_id:customer,location:'Dubai',gc_code:'GC-1005',batch_code:'WH-TEST',photos:['own/test.jpg'],received_at:now},
  {id:id(402),directory_customer_id:id(102),location:'Dubai',photos:['other/test.jpg'],received_at:now},
];
fixtures.warehouse_receipt_cartons=[
  {receipt_id:id(401),customer_directory_id:customer,carton_code:'BOX-101'},
  {receipt_id:id(401),customer_directory_id:id(102),carton_code:'FOREIGN-102'}
];
fixtures.__rpcResults={[api]:query};
const invoke=async(action,data={},actor=user)=>{
  globalThis.__token=actor;
  const response=await handle(new Request('https://example.invalid/functions/v1/customer-self',{
    headers:{authorization:'Bearer local',origin:'https://globallcloud.com','content-type':'application/json'},
    ...action?{method:'POST',body:JSON.stringify({action,data})}:{}
  }));
  return {status:response.status,body:await response.json()};
};
const pageRequest={customer,filter:'all',before:null};
const bulk='mark_notifications_read',listing='notification_page';
assert.equal((await invoke(listing,pageRequest,null)).status,401);
assert.equal((await invoke(listing,pageRequest,id(203))).status,403);
assert.equal((await invoke(listing,pageRequest,other)).status,409);
assert.equal((await invoke(bulk,{customer,ids:[id(65)]},other)).status,409);
for(const data of [{ids:[]},{ids:[id(2),id(2)]},{ids:[id(1)],user:other},{ids:['x']},
                   {ids:rows.slice(0,31).map(r=>r.id)}]) {
  assert.equal((await invoke(bulk,{customer,...data})).status,400);
}
for(const input of [{filter:'staff'},{before:'bad'},{before:0},{ids:[id(1)]}]) {
  assert.equal((await invoke(listing,{...pageRequest,...input})).status,400);
}
assert.equal((await invoke('mark_notification_read',{})).status,400);
assert.equal(writes.length,0);
const initial=await invoke();
assert.equal(initial.status,200);
assert.equal(initial.body.inbox?.total,65);
assert.equal(initial.body.notifications.length,30);
assert.equal(initial.body.inbox.next,id(36));
const old=await invoke(listing,{...pageRequest,before:id(6)});
assert.equal(old.status,200);
assert.equal(old.body.notifications.length,5);
const receipt=old.body.notifications.at(-1);
assert.equal(receipt.receipt_id,id(401));
assert(!!receipt.receipt_photos[0]?.startsWith('https://signed.test/warehouse-receipts/'));
assert.match(receipt.body,/BOX-101/);
assert.doesNotMatch(JSON.stringify(receipt),/FOREIGN|other\/test/);
const signed=fixtures.__signed.length;
fixtures.warehouse_receipts[0].directory_customer_id=id(102);
assert.equal((await invoke(listing,{...pageRequest,before:id(6)})).status,503);
assert.equal(fixtures.__signed.length,signed);
fixtures.warehouse_receipts[0].directory_customer_id=customer;
fixtures.__rpcErrors={[api]:{message:'gc_conflict'}};
assert.equal((await invoke(listing,pageRequest)).status,409);
fixtures.__rpcErrors[api].message='internal';
const unavailable=await invoke();
assert.equal(unavailable.status,200);
assert.equal(unavailable.body.inbox.unavailable,true);
assert.equal(unavailable.body.profile.id,customer);
assert.equal((await invoke(bulk,{customer,ids:[id(1)]})).status,503);
delete fixtures.__rpcErrors;
assert.equal(writes.length,0);
console.log('Active owner, scoped cursor, old signed receipts, invalid batches and an isolated inbox outage passed.');

// The UI and the handler share the same synthetic inbox, including older pages.
const browser=await launchStaffBrowser();
const baseURL=new URL(process.env.GC_SITE_URL||'http://127.0.0.1:8788').origin;
try {
 const context=await browser.newContext({baseURL,viewport:{width:390,height:844},isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'});
 await context.route('**/*',onlySiteGet(baseURL));
 await context.routeWebSocket('**/*',()=>{});
 await seedSession(context,'customer');
 const page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(13000);
 await installMocks(page,{role:'customer'});
 let failListing=false,uncertain=false;
 await page.route('**/functions/v1/customer-self*',async route=>{
   const request=route.request();
   const headers={'access-control-allow-origin':baseURL,'access-control-allow-headers':'*','access-control-allow-methods':'GET,POST,OPTIONS'};
   if(request.method()==='OPTIONS')return route.fulfill({status:204,headers,body:''});
   if(request.method()==='GET'){
     const {body}=await invoke();
     return route.fulfill({headers,json:{...account,notifications:body.notifications,inbox:body.inbox}});
   }
   const {action,data}=request.postDataJSON();
   seen.push(action);
   if(action===listing&&failListing)return route.fulfill({headers,status:503,json:{error:'busy'}});
   const result=await invoke(action,data);
   return route.fulfill({headers,status:result.status,json:action===bulk&&uncertain?{ok:true}:result.body});
 });
 const click=action=>page.locator('[data-inbox-action="'+action+'"]').click();
 const filter=key=>page.locator('[data-inbox-filter="'+key+'"]');
 const shown=page.locator('#notificationList .row-item');
 const ready=()=>page.locator('#customerInbox[aria-busy=false] [data-inbox-filter=all]').waitFor();
 await page.goto('/#notifications');
 await ready();
 assert.equal(await shown.count(),30);
 assert.equal(await filter('unread').locator('bdi').textContent(),'63');
 assert.equal(await page.locator('[data-count=notifications]').first().textContent(),'63');
 assert.equal(await shown.first().locator('img,a').count(),0);
 assert.equal(await shown.nth(2).locator('a').count(),0,'archived event has no link');
 const href=await shown.nth(1).locator('a').getAttribute('href');
 assert.ok(href?.startsWith('#load/'),'load opens directly');
 assert.ok((await shown.nth(3).locator('a').getAttribute('href')).startsWith('#shipment/'));
 await shown.nth(1).locator('a').click();
 await page.locator('[data-view=load]:visible').waitFor();
 assert.equal(await page.evaluate(()=>location.hash),href);
 await page.evaluate(()=>{location.hash='notifications'});
 await ready();
 assert.equal(writes.length,0,'visiting the inbox and a link never marks anything read');
 await click('older');await ready();
 assert.match(await shown.first().innerText(),/Entry 35/);
 for(const [lang,width] of [['ckb',320],['ar',390],['en',1120]]){
   await page.setViewportSize({width,height:830});
   await setSiteLanguage(page,lang);
   await ready();
   assert.match(await shown.first().innerText(),/Entry 35/);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),lang+' horizontal overflow');
 }
 await click('mark');await ready();
 assert.equal(writes.length,1);
 assert.equal(writes[0].length,28,'only unread IDs on the displayed page are marked');
 assert.equal(await filter('unread').locator('bdi').textContent(),'35');
 assert.equal(await page.locator('[data-count=notifications]').first().textContent(),'35');
 assert.equal(await page.locator('[data-read-all]').count(),0);
 await click('older');await ready();
 assert.equal(await shown.count(),5);
 assert.equal(await page.locator('[data-inbox-action=older]').isDisabled(),true);
 await click('newer');await ready();
 assert.match(await shown.first().innerText(),/Entry 35/);
 failListing=true;
 await filter('unread').click();await ready();
 assert.equal(await page.locator('[data-inbox-action=retry]').count(),1);
 assert.match(await shown.first().innerText(),/Entry 35/);
 failListing=false;
 await click('retry');await ready();
 await filter('cargo').click();await ready();
 assert.ok((await shown.count())<30);
 uncertain=true;
 await page.locator('[data-read]').first().click();await ready();
 assert.equal(writes.length,2);
 assert.equal(await page.locator('[data-read]').first().isDisabled(),true);
 uncertain=false;
 await click('retry');await ready();
 assert.equal(writes.length,2,'refresh never resubmits a write');
 await filter('all').click();await ready();
 assert.equal(await filter('unread').locator('bdi').textContent(),'34');
 assert.deepEqual(errors,[]);
 console.log('65 notices, per-page acknowledgement, archive, direct load links, three languages, partial replies and pagination passed.');
 await context.close();
}finally{await browser.close()}
