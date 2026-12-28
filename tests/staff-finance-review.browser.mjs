import assert from 'node:assert/strict';
import {launchStaffBrowser,staffPage} from './harness/staff-page.mjs';
import {staffProfile} from './harness/mock-supabase.mjs';
const browser=await launchStaffBrowser();
const id='12345678-2222-4333-8444-555555555555',version='e'.repeat(32);
const when='2026-11-30T06:00:00Z',writes=[],books=[],attempts=[];
const review={id,kind:'expense',company_link:true,description:'Storage <img/>',load_code:'LOAD 12',
  currency:'IQD',amount:3500000,units_per_usd:1500,created_at:when,business_day:'2026-11-30',author:'<img src=x>',can_decide:true};
const cash=[{branch:'hawler',currency:'IQD',expected:15000,counted:15000,difference:0,used:true}];
const route={origin:'dubai',mode:'air',loads:3,billed:100,carrier:50,expenses:10,linked:5,incomplete:0,net:40};
const rows={pending:[review,{...review,id:'no',can_decide:false}],history:[{...review,approved:false,reason:'Check again',reviewer:'Manager',reviewed_at:when}],
  reconcile:[{id,direction:'in',source_ref:'Sheet-1',currency:'IQD',amount:15000,entry_date:'2026-11-30',eligible:true,version}],
  company:[],margins:[route],loans:[{party:'Supplier',side:'dubai',amount_usd:140}],month:[],
  gaps:[{id,origin:'dubai',mode:'land',load_code:'A123',load_id:id,gc_code:'GC-340',billing_unit:'cbm',item_type:'Box',price_missing:true,quantity_missing:true}]};
function overrides(role){
 return {
  'fn:staff-auth-verify':{authorized:true,staff:{...staffProfile(),role}},
  'fn:finance-control/':{kind:'finance',summary:{},customers:[],cash_entries:[],cash_balances:[],transactions:[],company_costs:[]},
  'fn:business-controls':(_,req)=>{
    if(req.method()==='GET')return {ok:true,count:0};
    const {action,data}=req.postDataJSON();
    if(action==='finance_review'){
      books.push(data);const tab=data.tab;
      return {ok:true,tab,counters:{pending:2,unassigned:9,gaps:4,loans:29},rows:rows[tab],page:data.page,more:false,
        summary:{version,ready:true,through:data.day,cash,checks_needed:0,unassigned:0,pending:0,active:[route],
        totals:[{side:'dubai',usd:140,n:1,iqd:0,aed:0,undated:1}]}};
    }
    if(['propose_cash','decide_finance','cash_period','propose_company'].includes(action)){
      writes.push({action,data});return {ok:true,saved:data.key};
    }
    return {ok:true};
  },
 };
}
try{
 const {page:p,context,errors}=await staffPage(browser,{tab:'finance',width:320,overrides:overrides('super_admin')});
 p.setDefaultTimeout(11000);
 const lang=code=>p.evaluate(k=>window.GCLocale.set(k),code);
 await p.locator('#financeTop .ws-fold').click();
 await p.locator('[data-tool=finance-review]').click();
 const panel=p.locator('dialog[data-work=finance-review]'),find=selector=>panel.locator(selector);
 const ready=()=>find('.gb-body:not([aria-busy]) [data-area]').waitFor();
 const go=async tab=>{await find('[data-area]').selectOption(tab);await ready();assert.equal(await find('[data-area]').inputValue(),tab)};
 const check=async label=>{
  assert.deepEqual(await find('.gb-body,.gb-form,.gb-grid,.gb-cell,.gb-sheet,.gb-tools,button').evaluateAll(els=>
    els.filter(x=>x.clientWidth&&x.scrollWidth>x.clientWidth+2).map(x=>[x.className,x.scrollWidth,x.clientWidth])),[],label);
  assert.equal(await find('img').count(),0);
 };
 const post=async (form,action)=>{
   const n=writes.length;
   await form.locator('button[type=submit]').evaluate(b=>{b.click();b.click()});await find('.gb-success').waitFor();
   assert.equal(writes.length,n+1,action);assert.equal(writes.at(-1).action,action);
   assert.match(writes.at(-1).data.key,/^[\da-f-]{36}$/);
 };
 await ready();
 const f=find('[data-decide]');assert.equal(await f.count(),1);
 await f.locator('[name=decision]').selectOption('decline');await f.locator('[name=reason]').fill('Receipt incorrect');
 const record=await f.getAttribute('data-id');
 for(const [l,w] of [['ckb',320],['ar',390],['en',1280]]){
   await lang(l);await p.setViewportSize({width:w,height:800});await check(l);
   assert.equal(await f.getAttribute('data-id'),record);
   assert.equal(await f.locator('[name=decision]').inputValue(),'decline');
   assert.equal(await panel.getAttribute('dir'),l==='en'?'ltr':'rtl');
   if(process.env.GC_PROOF)await panel.screenshot({path:process.env.GC_PROOF+'-review-'+l+'.png'});
 }
 assert.equal(books.length,1);
 await post(f,'decide_finance');assert.equal(writes.at(-1).data.approve,false);
 await p.setViewportSize({width:320,height:805});
 for(const l of ['en','ar','ckb']){
   await lang(l);
   for(const tab of Object.keys(rows)){
     if(await find('[data-area]').inputValue()!==tab)await go(tab);
     await check(l+tab);
     if(l==='en')assert.doesNotMatch(await panel.innerText(),/[\u0600-\u06ff]/);
   }
 }
 await lang('en');assert.match(await panel.innerText(),/GC-340/);
 await go('reconcile');
 const m=find('[data-match]');assert.equal(await m.locator('[name=branch]').inputValue(),'');
 assert.equal(await m.locator('option[value=dubai]').count(),0);
 await m.locator('[name=branch]').selectOption('hawler');await m.locator('[name=units]').fill('1500');
 await m.locator('[name=evidence]').fill('Book sheet 55');await post(m,'propose_cash');
 assert.equal(writes.at(-1).data.version,version);assert.equal(writes.at(-1).data.cash_id,id);
 await go('company');
 const co=find('[data-company]');
 await co.locator('[name=currency]').selectOption('IQD');await co.locator('[name=branch]').selectOption('dubai');
 await co.locator('[name=amount]').fill('15000.5');await co.locator('[name=description]').fill('Trip');
 await co.locator('[name=evidence]').fill('Paper sheet 324');
 assert.equal(await co.evaluate(el=>el.checkValidity()),false);
 await co.locator('[name=amount]').fill('15000');await post(co,'propose_company');
 await go('month');
 const period=find('[data-period]');
 const d=books.at(-1).day;
 await period.locator('[name=month]').fill('1999-02');await period.locator('[name=reason]').fill('Counted');
 assert.equal(await period.evaluate(el=>el.checkValidity()),false);
 await period.locator('[name=month]').fill(d.slice(0,7));await post(period,'cash_period');
 assert.equal(writes.at(-1).data.day,d);assert.equal(writes.at(-1).data.change,'lock');
 await find('[data-gb-close]').click();
 const originalWrites=writes.length;
 for(const [tab,selector] of [['reconcile','[data-match]'],['gaps','[data-fix]']]){
   rows[tab].unshift({...rows[tab][0],id:'not-the-requested-record',source_ref:'OTHER-009',load_code:'OTHER-009'});
   const link=async ref=>{
     await p.evaluate(args=>window.GCTools.open('finance-review',args),{tab,page:2,workSubject:ref});
     await find('[data-source-list]').waitFor();
     assert.equal(books.at(-1).page,2);
     assert(!('workSubject' in books.at(-1)));
   };
   await link(id);
   assert.equal(await find(selector).count(),1);
   assert.doesNotMatch(await panel.innerText(),/OTHER-009/);
   await find('[data-gb-close]').click();
   await link('missing-after-refresh');
   assert.equal(await find(selector).count(),0);
   assert.equal(await find('.gb-warn').count(),1);
   await find('[data-source-list]').click();await ready();
   assert.equal(await find(selector).count(),2);
   await find('[data-gb-close]').click();
 }
 assert.equal(writes.length,originalWrites);
 await p.route('**/rest/v1/ledger_cash_entries*',async r=>{
   if(r.request().method()!=='POST')return r.fallback();
   attempts.push(r.request().postDataJSON().source_ref);
   await r.fulfill({status:409,contentType:'application/json',body:JSON.stringify({code:attempts.length===1?'P0001':'23505',message:'Unknown'})});
 });
 await p.locator('#gcCashToggle').click();await p.locator('#gcCashForm [name=amount]').fill('100');
 await p.locator('#gcCashBranch').selectOption('dubai');await p.locator('#gcCashFx').fill('3.67');
 for(let i=0;i<2;i++){
   await p.locator('#gcCashSave').click();
   await p.locator('#gcCashSave:enabled').waitFor();
 }
 assert.equal(attempts.length,2);assert.ok(attempts[0]&&attempts[0]===attempts[1]);
 assert.deepEqual(errors,[]);
 await context.close();
 const other=await staffPage(browser,{tab:'overview',overrides:overrides('warehouse_china')});
 assert.equal(await other.page.evaluate(()=>{window.GCTools.open('finance-review');return !!document.querySelector('dialog[data-work]')}),false);
 await other.context.close();
 console.log('✓ 8 financial review screens in three languages. Explicit month, FX & receipt checks, no self-approval UI, one key per cash retry');
}finally{await browser.close()}
