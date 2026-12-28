import assert from 'node:assert/strict';
import { launchStaffBrowser,staffPage,onlySiteGet } from './harness/staff-page.mjs';
import { installMocks,seedSession,staffProfile } from './harness/mock-supabase.mjs';

const browser=await launchStaffBrowser();
const baseURL=new URL(process.env.GC_SITE_URL||'http://127.0.0.1:8798').origin;
const code='12345678-2222-4333-8444-555555555555';
const when='2026-12-18T07:00:00Z';
const prices=[
  {id:code,origin:'dubai',mode:'air',unit:'kg',product:'Laptop',usd:10.5},
  {id:'two',origin:'china',mode:'sea',unit:'cbm',product:'Container (Per Meter)',usd:300,min_days:50,max_days:60},
];
const book={book:[{currency:'IQD',revenue:999999999.90,costs:350000,net:999649999.9},{currency:'USD',revenue:85,costs:10,net:75}],
  start:'2026-12-01',through:'2026-12-18',loads:{closed:2,revenue:50,net:12}};
const accounts=[['hawler','IQD'],['hawler','USD'],['dubai','AED'],['dubai','USD']].map(([branch,currency],i)=>
  ({branch,currency,opening:5000,receipts:350,disbursements:50,expected:5300,ledger_version:'test',revision:i===1?1:0,stale:i===1}));
const result={id:code,load_code:'DOUBLE-WIDE-TEST',origin:'china',mode:'sea',billed:180,carrier:100,expenses:30,net:50,status:'arrived'};
const written=[];
let emptyCatalog=false,readyToSign=false;
const reviewActions=[];
const watches=[];
let backupResult={kind:'backup_status',enabled:true,state:'failed',setup_failed:true,started_at:when};
const service=(url,req)=>{
  if(req.method()==='GET' && url.search==='?case_count=1')return {ok:true,count:0};
  if(req.method()==='GET' && url.search==='?warehouse_count=1')return {ok:true,count:2};
  if(req.method()==='GET' && url.search==='?erbil_attention=1')return {ok:true,review:0};
  const {action,data}=req.postDataJSON();
  const ok=true;
  switch(action){
    case 'arrivals':return {ok,rows:[],page:0,more:false};
    case 'owner':return {ok,day:book,month:book,cash:accounts,received:31,inbound:15,unassigned:6,debts:[{source:'cargo',currency:'IQD',total:100000,overdue:5000}],
      alerts:{missing:2,late_load:5},outbox:{pending:2,failed:1},staff:[{name:'<x> Example',actions:53,reviews:1,last_at:when}],checked_at:when};
    case 'cash':return {ok,day:'2026-12-17',rows:accounts,unassigned:readyToSign?0:6,history:[],
      review:{used:3,recount:readyToSign?0:2,mismatch:0,unmatched:readyToSign?0:6,pending:0,ready:readyToSign,version:'1'.repeat(64),
        signed_at:reviewActions.length?when:null,signed_by:'Tester',changed:false}};
    case 'sign_day':reviewActions.push(data);return {ok,saved:data.key};
    case 'aging':watches.push(data.reminder);return {ok,reminders:[{reminder:7,currency:'USD',accounts:2,overdue:55},
      {reminder:15,currency:'IQD',accounts:2,overdue:500},{reminder:30,currency:'USD',accounts:1,overdue:75}],
      rows:[{reminder:30,due7:15,due15:0,due30:60,source:'cargo',gc_code:'GC-340',label:'Example',currency:'USD',total:90,under30:15,current_due:5,days30:30,days60:10,days90:20,undated:10}],page:0,more:false};
    case 'loads':return {ok,rows:[{...result,confidence:'pending',awaiting_usd:6},{...result,net:null}],page:0,
      report:{month:data.day||'2026-12-01',branches:[{branch:'dubai',loads:1,incomplete:1,overhead:[],cash:[]},
        {branch:'china',loads:1,expenses:30,carrier:100,billed:180,direct_net:50,after_overhead:43,overhead:[{amount:7,currency:'USD'}],cash:[]},
        {branch:'hawler',loads:0,overhead:[],cash:[{currency:'IQD',received:5200,spent:400}]},
        {branch:'unknown',loads:0,overhead:[{amount:100,currency:'IQD'}],cash:[]} ]}};
    case 'expenses':return {ok,load:result,expenses:[],pending:[{description:'Awaiting review',amount:6,currency:'USD',created_at:when}],available:[{id:code,description:'Storage',amount:7500,currency:'IQD',occurred_at:when}],write:true};
    case 'warehouse':return {ok,rows:[{kind:'missing',origin:'china',expected:3,actual:2,code:'CN',gc_code:'GC-340'}],page:0};
    case 'reviews':return {ok,rows:[{staff:'A',reason:'other',tracking:'TEST-123',selected:'GC-340',codes:['GC-240'],assigned:'GC-340',at:when}],page:0};
    case 'transit':return {ok,rows:[{id:code,kind:'load',code:'CN-001',origin:'china',mode:'sea',eta_day:'2026-12-13',days_left:-2,reason:'weather'}],page:0};
    case 'quote':{const price=prices.find(r=>r.id===data.rate_id);const quantity=data.quantity;
      return {ok,quantity,rate_id:price.id,rate:price.usd,unit:price.unit,usd:quantity*price.usd,iqd:quantity*price.usd*1500,minimum:quantity<1,checked_at:when};}
    case 'catalog':return {ok,rates:emptyCatalog?[]:prices};
    case 'close_cash':case 'add_expense':case 'set_transit':written.push({action,data});return {ok,saved:data.key};
    default:return {ok:false};
  }
};
const overrides={'fn:business-controls':service,
  'fn:finance-control/':url=>url.searchParams.has('backup_status')?backupResult:
    {kind:'finance',transactions:[],summary:{},company_costs:[],customers:[],cash_entries:[],cash_balances:[]},
  'fn:operations-v4/':url=>url.searchParams.get('kind')==='pricing'?{items:[],rates:[{id:code,rate_key:'test',product_type:'Laptop',origin_key:'dubai',destination_key:'erbil',transport_mode:'air',is_active:true,currency:'USD',amount:10.5,unit:'kg'}],exchange_rates:[]}:{items:[]}};
const shot=async (p,key)=>{if(process.env.GC_SHOTS)await p.screenshot({path:process.env.GC_SHOTS+'/'+key+'.png'});};
async function fit(page,label){
 const bad=await page.locator('html,.gc-business,.gb-body,.gb-sheet,.gb-form,.gb-cell,.gb-info,.gb-tools,.gb-grid,.rate-result,#rateForm').evaluateAll(els=>
  els.filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+2).map(el=>[el.tagName,el.className,el.clientWidth,el.scrollWidth]));
 assert.deepEqual(bad,[],label+' clipping '+JSON.stringify(bad));
}
try{
 // Authentication runs independently of the optional tools. Force both possible
 // arrival orders without blocking the controller or retrying a form submission.
 let toolsUrl;
 const {page,errors,context}=await staffPage(browser,{tab:'overview',overrides,width:375,
   beforeNavigate:p=>p.route('**/gc-business-controls.js*',route=>{
     toolsUrl=route.request().url();
     return route.fulfill({contentType:'application/javascript',body:'/* Simulated delayed optional module */'});
   },{times:1})
 });
 page.setDefaultTimeout(12000);
 await page.locator('.tower-hero').waitFor();
 assert.ok(toolsUrl && await page.evaluate(()=>!window.gcBusiness),'Dashboard renders independently');
 await page.addScriptTag({url:toolsUrl+'&test=delayed'});
 const dialog=page.locator('dialog.gc-business[open]');
 const next=async mode=>{
   if(await dialog.locator('[data-go]').isVisible())await dialog.locator('[data-go]').selectOption(mode);
   else await dialog.locator('[data-section="'+mode+'"]').click();
   await dialog.locator('.gb-body:not([aria-busy])').waitFor();
 };
 const close=async()=>{await dialog.locator('[data-gb-close]').click();await dialog.waitFor({state:'detached'});};
 assert.equal(await page.locator('[data-biz=owner]').count(),1,'Mount after delayed module arrival');
 assert.equal(await page.locator('[data-open-care]').count(),1);
 await page.locator('[data-ws-space=tools]').click();
 await page.locator('[data-biz=owner]').click();
 await dialog.locator('a[href*="secrets/actions"]').waitFor();
 assert.equal(await dialog.locator('x').count(),0);
 assert.match(await dialog.innerText(),/999,649,999\.9 IQD/);
 await close();
 backupResult={...backupResult,run_id:1234,setup_failed:false,backup:'success',restore:'failure',report:'success'};
 await page.locator('[data-biz=owner]').click();
 await dialog.locator('a[href="https://github.com/AliBlbas/Globall-Cloud/actions/runs/1234"]').waitFor();
 assert.equal(await dialog.locator('a[href*="secrets/actions"]').count(),0);
 for (const [lang,width] of [['en',320],['ar',390],['ckb',768],['en',1366]]){
   await page.setViewportSize({width,height:800});
   await page.evaluate(l=>window.GCLocale.set(l),lang);
   await dialog.locator('.gb-body:not([aria-busy]) .gb-grid').first().waitFor();
   assert.equal(await dialog.getAttribute('dir'),lang==='en'?'ltr':'rtl');
   const headline={en:'Backup saved. Restore test failed.',ar:'نجح النسخ وفشل اختبار الاستعادة.',ckb:'پاشەکەوت کرا. گەڕاندنەوە شکستی هێنا.'};
   assert.ok((await dialog.innerText()).includes(headline[lang]));
   const navHeight=await dialog.locator('nav').evaluate(el=>el.offsetHeight);
   assert.ok(navHeight>40 && navHeight<85,'Navigation fits on one row at '+width+'px. Height '+navHeight);
   assert.equal(await dialog.locator('[data-go]').isVisible(),width<=1100);
   assert.equal(await dialog.locator('button[data-section]').first().isVisible(),width>1100);
   await fit(page,lang+width);
   await shot(page,'owner-'+lang+width);
 }
 await close();
 backupResult={...backupResult,state:'running',restore:'running',report:'pending',stage:'restoreFiles'};
 await page.locator('[data-biz=owner]').click();
 await dialog.locator('a[href*="/actions/runs/1234"]').waitFor();
 await page.setViewportSize({width:375,height:812});
 for (const [lang,caption] of [['ckb','گەڕاندنەوە تاقی دەکرێتەوە'],['ar','جارٍ اختبار الاستعادة'],['en','Testing the restore']]){
   await page.evaluate(l=>window.GCLocale.set(l),lang);
   await dialog.getByText(caption,{exact:true}).waitFor();
   await fit(page,'owner-active-'+lang);
 }
 await next('cash');
 const cash=dialog.locator('form[data-count-cash="0"]');
 await cash.locator('input[name=counted]').fill('5250');
 assert.match(await cash.locator('output').innerText(),/-50 IQD/);
 await cash.locator('button[type=submit]').click();assert.equal(written.length,0);
 await cash.locator('[name=note]').fill('Fixture');
 const draftKey=await cash.getAttribute('data-submission');
 for(const lang of ['ar','ckb','en']){
   await page.evaluate(l=>window.GCLocale.set(l),lang);
   assert.equal(await dialog.getAttribute('lang'),lang);
   assert.equal(await cash.locator('[name=note]').inputValue(),'Fixture');
   assert.equal(await cash.locator('[name=counted]').inputValue(),'5250');
   assert.equal(await cash.getAttribute('data-submission'),draftKey);
   assert.match(await cash.locator('output').innerText(),/-50 IQD/);
 }
 await fit(page,'cash');await shot(page,'cash');
 await cash.locator('button[type=submit]').click();
 await dialog.locator('.gb-success').waitFor();
 assert.ok(written[0].data.key && written[0].data.branch==='hawler' && written[0].data.currency==='IQD' && written[0].data.counted==='5250');
 assert.equal(await dialog.locator('[data-sign-day]').count(),0);
 readyToSign=true;
 await dialog.locator('[data-reload]').click();
 const sign=dialog.locator('form[data-sign-day]');
 await sign.waitFor();
 await sign.locator('button[type=submit]').click();
 assert.equal(reviewActions.length,0);
 await sign.locator('select').selectOption('yes');
 await sign.locator('button[type=submit]').click();
 await dialog.locator('[data-day-review]').filter({hasText:'Tester'}).waitFor();
 assert.equal(reviewActions[0].confirm,true);assert.equal(reviewActions[0].version.length,64);
 await next('aging');await fit(page,'aging');
 for(const threshold of [7,15,30]){
   await dialog.locator('[data-watch="'+threshold+'"]').click();
   await dialog.locator('[data-watch="'+threshold+'"][aria-pressed=true]').waitFor();
   assert.equal(watches.at(-1),threshold);
 }
 assert.match(await dialog.innerText(),/GC-340/);
 await next('loads');
 assert.match(await dialog.innerText(),/incomplete/);
 assert.match(await dialog.innerText(),/Expense awaiting approval/);
 assert.match(await dialog.innerText(),/43 USD/);
 await dialog.locator('[data-area-report] summary').click();
 assert.match(await dialog.innerText(),/5,200 IQD/);
 for(const [lang,width] of [['ckb',390],['ar',320],['en',375]]){
   await page.setViewportSize({width,height:844});
   await page.evaluate(l=>window.GCLocale.set(l),lang);
   await fit(page,'branches-'+lang);await shot(page,'branch-'+lang);
 }
 await dialog.locator('[data-expenses]').first().click();
 const expense=dialog.locator('[data-expense]');
 await expense.locator('[name=cost_id]').selectOption(code);
 await expense.locator('[name=rate]').fill('1500');
 assert.match(await expense.locator('output').innerText(),/5 USD/);
 await fit(page,'expenses');
 await expense.locator('button[type=submit]').click();
 await dialog.locator('.gb-success').waitFor();
 assert.match(await dialog.innerText(),/Awaiting review/);
 assert.match(await dialog.locator('.gb-success').innerText(),/another manager/);
 assert.equal(written[1].data.cost_id,code);
 assert.equal(written[1].data.currency,'IQD');
 await next('reviews');assert.match(await dialog.innerText(),/GC-240/);
 await next('warehouse');assert.match(await dialog.innerText(),/Arrival scans short/);
 await next('transit');
 await dialog.locator('summary').first().click();
 await dialog.locator('select[name=reason]').selectOption('customs');
 await dialog.locator('form[data-transit] button[type=submit]').click();
 await dialog.locator('.gb-success').waitFor();
 assert.equal(written[2].data.reason,'customs');
 await close();
 await page.goto('/staff-os-v5.html?tab=pricing');
 await page.locator('[data-biz=quote]').first().click();
 await dialog.locator('output').filter({hasText:'10.5 USD'}).waitFor();
 await close();
 assert.deepEqual(errors,[]);
 await context.close();
 console.log('✓ Owner, isolated daily counts, reconciliation, aging, allocated costs, reviews, ETA and pricing at 320–1366 px in three languages');
 const worker=await staffPage(browser,{tab:'overview',overrides:{...overrides,'fn:staff-auth-verify':{authorized:true,staff:{...staffProfile(),role:'warehouse_uae'}}}});
 await worker.page.locator('[data-ws-space=tools]').click();
 await worker.page.locator('[data-biz=warehouse]').first().waitFor();
 assert.equal(await worker.page.locator('[data-biz=owner],[data-biz=cash],[data-biz=reviews],[data-biz=loads]').count(),0);
 await worker.context.close();
 const customer=await browser.newContext({baseURL,viewport:{width:375,height:812},isMobile:true,hasTouch:true,serviceWorkers:'block'});
 await customer.route('**/*',onlySiteGet(baseURL));
 await customer.routeWebSocket('**/*',()=>{});
 await seedSession(customer,'customer');
 const p=await customer.newPage();p.setDefaultTimeout(15000);
 p.on('pageerror',e=>errors.push(e.message));
 await installMocks(p,{role:'customer',overrides:{'fn:business-controls':service}});
 await p.goto('/#requests');
 await p.locator('[data-request-mode="quote"]').click();
 await p.locator('#rateTotal').filter({hasText:'$10.5'}).waitFor();
 await p.locator('#rateRoute').selectOption('china/sea');
 await p.locator('#rateQty').fill('2');
 await p.locator('#rateTotal').filter({hasText:'$600'}).waitFor();
 for(const l of ['ar','en','ckb']){
   await p.evaluate(l=>window.GCLocale.set(l),l);
   await p.locator('#rateTotal').filter({hasText:'$600'}).waitFor();
   assert.match(await p.locator('#rateMeta').innerText(),/CBM/);
   await fit(p,'portal '+l);
 }
 await p.locator('#rateQty').fill('-2');assert.equal(await p.locator('#rateTotal').innerText(),'—');
 emptyCatalog=true;
 await p.locator('#refreshRates').click();
 await p.waitForFunction(()=>document.getElementById('rateKind').disabled && document.getElementById('rateKind').options.length===0);
 assert.equal(await p.locator('#rateTotal').innerText(),'—');
 assert.deepEqual(errors,[]);
 console.log('✓ Warehouse role isolated. Portal quantities, current quotes, sea volume, empty rates and language changes');
}finally{await browser.close();}
