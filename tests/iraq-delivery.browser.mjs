// Every account and request is synthetic. Only static assets may leave the harness.
import assert from 'node:assert/strict';
import {launchStaffBrowser,setSiteLanguage,staffPage} from './harness/staff-page.mjs';
import {staffProfile} from './harness/mock-supabase.mjs';
const browser=await launchStaffBrowser();
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const item=id(101),ticket=id(213),at='2026-12-19T01:02:03Z';
let leg=null,proof=null,request=ticket,pin=false;
const events=[];
function api(url,req){
  if(req.method()==='GET'&&url.search==='?erbil_attention=1')return {ok:true,review:leg&&leg.state!=='returned'?0:1};
  if(req.method()!=='POST')return {ok:true};
  const {action,data:d}=req.postDataJSON();
  if(action==='erbil_board'){
    const row={item_id:item,load_code:'51',customer_label:'Sample',gc_code:'GC-907',goods:'Items',mode:'forward',
      expected:1,scanned:1,lines:1,age_days:1,ready:!leg,transit:leg?.state,carrier:leg?.carrier,tracking:leg?.tracking,
      city:'دهوك',present_at:at,source:'portal',attention:!leg?'unsent':null};
    return {ok:true,tab:d.tab,days:d.days,ages:{0:1},counts:{all:1,review:1},cities:['دهوك'],rows:[row],total:1,skip:0};
  }
  if(action==='erbil_choice'){
    const current={mode:'forward',request,source:'portal',recipient:'Sample',city:'دهوك',phone:'+9647500000000',
      address:'Test building',customer_pays:true,at};
    return {ok:true,available:true,item,version:'a'.repeat(64),current,local_delivery:leg,history:[],
      code:'51',name:'Sample',goods:'Items',gc:'GC-907',expected:1,scanned:1,lines:1,ready:leg?.state!=='carrier',
      assigned:leg?.state==='carrier',manifest:leg?.state==='returned'?null:{ready:true,version:'b'.repeat(64),
        lines:[{item,goods:'Items <test>',load:'51',protected:pin}]}};
  }
  if(action==='iraq_event'){
    assert.ok(d.confirmed);assert.equal(d.request,request);
    assert.ok(d.photo.startsWith('/9j/'));assert.ok(!d.actor&&!d.staff);
    events.push(d);
    if(d.kind==='send'){
      assert.equal(d.tracking,'ABC-1234');assert.equal(leg,null);
      leg={state:'carrier',id:d.key,carrier:d.carrier,tracking:d.tracking,sent:at};proof=null;
    }else{
      assert.equal(d.shipment,leg.id);
      if(pin){assert.equal(d.item,item);assert.equal(d.pin,'01234567')}
      leg={...leg,state:d.kind,outcome:d.key,finished:at,return_note:d.note};
      proof={id:d.key,state:d.kind,at,reason:d.kind==='returned'?d.note:null};
    }
    return {ok:true,saved:d.key,remaining:d.kind==='send'?1:0};
  }
  if(action==='iraq_log'){
    const row={id:leg.id,request_id:request,city:'دهوك',gc_code:'GC-907',loads:'51',carrier:leg.carrier,tracking:leg.tracking,sent_at:at,
      delivered:leg.state==='delivered'?1:0,remaining:leg.state==='carrier'?1:0,returned:leg.state==='returned'?1:0,
      pending_item:leg.state==='carrier'?item:null,proof:proof?[proof]:[]};
    return {ok:true,rows:[row],total:1,skip:0};
  }
  if(action==='iraq_proof'){
    assert.equal(d.request,request);
    return {ok:true,image:'data:image/jpeg;base64,'+events.find(x=>x.key===d.key).photo};
  }
  return {ok:true};
}
try{
 const {page:p,context,errors}=await staffPage(browser,{tab:'loads-erbil',width:390,overrides:{
   'fn:staff-auth-verify':{authorized:true,staff:{...staffProfile(),role:'warehouse_erbil',branch:'hawler'}},
   'fn:business-controls':api}});
 p.setDefaultTimeout(9000);
 const host=p.locator('dialog[open][data-work=erbil-requests]');
 const q=s=>host.locator(s),field=k=>q('[name="'+k+'"]');
 const wait=async()=>q('.gb-body:not([aria-busy]) [data-work-refresh]').waitFor();
 async function check(label){
   const overflow=await host.locator('form,button,.gce-check,.gce-current,.gce-meta,.gce-leg,.gce-log-find,input,select').evaluateAll(list=>
     list.filter(x=>x.clientWidth&&x.scrollWidth>x.clientWidth+4&&x.type!=='file').map(x=>[x.nodeName,x.className,x.scrollWidth,x.clientWidth]));
   assert.deepEqual(overflow,[]);
   assert.equal(await host.locator('test').count(),0);
   if(process.env.GC_SHOTS)await p.screenshot({path:process.env.GC_SHOTS+'/domestic-'+label+'.png',animations:'disabled'});
 }
 const sample=Buffer.from(await p.evaluate(()=>{
   const c=document.createElement('canvas');c.width=128;c.height=80;
   const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,128,80);g.fillStyle='black';g.fillText('TEST RECEIPT',12,20);
   return c.toDataURL('image/png').split(',')[1];
 }),'base64');
 async function commit(){
   await field('photo').setInputFiles({name:'sample.png',mimeType:'image/png',buffer:sample});
   await field('confirmed').check();
   await q('[data-local-event] [type=submit]').click();await wait();
   await q('[data-local-filter]').waitFor();
   await p.waitForFunction(value=>[...document.querySelectorAll('[data-tool=erbil-requests]')]
     .some(el=>el.dataset.erbilReview===value),leg.state==='returned'?'1':'0');
   await q('[data-local-proof]').first().locator('xpath=ancestor::details/summary').click();
   await q('[data-local-proof]').first().click();
   await q('img[data-proof]').first().waitFor();
 }
 for(const [lang,width,kind] of [['ckb',390,'returned'],['ar',320,'delivered'],['en',1040,'delivered']]){
   request=id(events.length+220);leg=null;pin=false;
   await p.setViewportSize({width,height:844});await setSiteLanguage(p,lang);
   await p.locator('[data-tool=erbil-requests]').first().click();await wait();
   await q('[data-gce-open]').first().click();await wait();
   await q('[data-iraq=send]').click();await wait();await check(lang+'-send');
   assert.equal(await q('[data-local-invoices]').count(),0,'warehouse role receives no invoice access');
   await field('carrier').fill('Example <test>');await field('confirmed').check();
   await field('tracking').fill('abc-١٢٣۴');
   assert.equal(await field('confirmed').isChecked(),false);
   await commit();await check(lang+'-sent');
   pin=lang==='ar';
   await q('[data-local-detail]').click();await wait();
   assert.equal(await q('[data-gce-handover],[data-choice-edit]').count(),0);
   await q('[data-gce-slip]').click();await q('img[data-proof]').waitFor();
   await check(lang+'-tracking');
   await q('[data-iraq="'+kind+'"]').click();await wait();
   await check(lang+'-'+kind);
   await field('note').fill('Test value');
   if(pin){await field('item').selectOption(item);await field('pin').fill('٠١٢٣٤٥٦٧')}
   await commit();assert.equal(events.at(-1).kind,kind);
   await check(lang+'-closed');
   await q('[data-gb-close]').click();await host.waitFor({state:'detached'});
 }
 assert.equal(events.length,6);assert.deepEqual(errors,[]);
 await context.close();
 // Admins may open the authorized finance history from a pristine handoff;
 // entering a carrier or photograph does not discard an unsaved handoff.
 leg=null;request=id(300);pin=false;
 const admin=await staffPage(browser,{tab:'loads-erbil',width:390,overrides:{
   'fn:staff-auth-verify':{authorized:true,staff:{...staffProfile(),role:'admin',branch:'all'}},
   'fn:business-controls':api,
   'fn:logistics-control-plane':(url,req)=>{
     assert.equal(req.method(),'GET');
     if(url.searchParams.get('kind')==='invoice_label'){
       assert.equal(url.searchParams.get('customer_gc_code'),'GC-907');
       const ref=url.searchParams.get('invoice_number');
       assert.ok(['FICTIONAL-101','FICTIONAL-102','FICTIONAL-103','FICTIONAL-104'].includes(ref));
       return {invoice:{id:id(900+Number(ref.slice(-2))),invoice_number:ref, status:'issued',currency:'USD',total:50,
         box_count:ref==='FICTIONAL-103'?4:14,bill_to_name:'Sample',bill_to_address:ref==='FICTIONAL-101'?'Wrong building':'Test building',
         customer_mobile:'07500000001',customer_mobile2:'07500000000'},customer_gc_code:'GC-907'};
     }
     return {items:[]};
   },
   'fn:finance-control':{transactions:[],summary:{},company_costs:[],customers:[]},
   'fn:finance-control/':{transactions:[],summary:{},company_costs:[],customers:[]}
 }});
 const ap=admin.page;ap.setDefaultTimeout(12000);
 const ah=ap.locator('dialog[open][data-work=erbil-requests]');
 await ap.locator('[data-tool=erbil-requests]').first().click();
 await ah.locator('[data-gce-open]').first().click();
 await ah.locator('[data-iraq=send]').click();
 await ah.locator('[name=carrier]').fill('Unsaved carrier');
 await ah.locator('[data-local-invoices]').click();
 assert.equal(await ah.locator('[name=carrier]').inputValue(),'Unsaved carrier');
 await ah.locator('[name=carrier]').fill('');
 await ah.locator('[data-local-invoices]').click();
 await ap.locator('#gcInvoiceHistoryPanel').waitFor();
 const modal=ap.locator('#gcInvoiceModal');
 await modal.locator('[data-delivery-find] input').fill('FICTIONAL-101');
 await modal.locator('[data-delivery-find] button').click();
 await modal.locator('[data-delivery-message]').waitFor();
 await ap.waitForFunction(()=>document.querySelector('[data-delivery-message]')?.textContent.includes('یەک ناگرنەوە'));
 assert.equal(await modal.locator('[data-delivery-print]').isDisabled(),true);
 await modal.locator('[data-invoice-close]').first().click();
 // Restart from the still-unsent handoff. No previous selection is retained.
 await ap.evaluate(()=>window.gcStaffLoadTab('loads-erbil'));
 await ap.locator('[data-tool=erbil-requests]').first().click();
 await ah.locator('[data-gce-open]').first().click();
 await ah.locator('[data-iraq=send]').click();
 await ah.locator('[data-local-invoices]').click();
 await modal.locator('[data-delivery-find] input').fill('FICTIONAL-102');
 await modal.locator('[data-delivery-find] button').click();
 await modal.locator('[data-delivery-confirm]').waitFor();
 assert.match(await modal.locator('.gcdl-label').first().innerText(),/FICTIONAL-102/);
 assert.match(await modal.locator('.gcdl-dest').first().innerText(),/دهۆک|دهوك|Duhok/i);
 assert.equal(await modal.locator('[data-delivery-print]').isDisabled(),true);
 await modal.locator('[data-delivery-confirm]').check();
 const ref=modal.locator('[data-delivery-paper-ref]'),count=modal.locator('[data-delivery-actual-count]'),print=modal.locator('[data-delivery-print]');
 // A different 14-carton invoice for the same customer is not the same batch.
 await ref.fill('FICTIONAL-104');await count.fill('14');assert.equal(await print.isDisabled(),true);
 await ref.fill('FICTIONAL-102');await count.fill('4');assert.equal(await print.isDisabled(),true);
 await count.fill('14');assert.equal(await print.isDisabled(),false);
 const phones=modal.locator('.gcdl-phones').first();
 assert.match(await phones.innerText(),/TEL 1: 07500000000/);
 assert.doesNotMatch(await phones.innerText(),/07500000001/,'unverified historical alternate omitted even though original slot 1');
 await modal.locator('[data-delivery-contact="1"]').check();
 assert.match(await phones.innerText(),/TEL 2: 07500000001/);
 await modal.locator('[data-delivery-contact="1"]').uncheck();
 assert.doesNotMatch(await phones.innerText(),/07500000001/);
 await ap.evaluate(()=>window.print=()=>{window.printed=true});
 await modal.locator('[data-delivery-print]').click();
 assert.equal(await ap.evaluate(()=>window.printed),true);
 await ap.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
 await modal.locator('[data-invoice-close]').first().click();
 await ap.evaluate(()=>window.gcStaffLoadTab('loads-erbil'));
 await ap.locator('[data-tool=erbil-requests]').first().click();
 await ah.locator('[data-gce-open]').first().click();
 await ah.locator('[data-iraq=send]').click();
 await ah.locator('[data-local-invoices]').click();
 await modal.locator('[data-delivery-find] input').fill('FICTIONAL-103');
 await modal.locator('[data-delivery-find] button').click();
 await modal.locator('[data-delivery-confirm]').waitFor();
 await modal.locator('[data-delivery-confirm]').check();
 await modal.locator('[data-delivery-paper-ref]').fill('FICTIONAL-103');
 await modal.locator('[data-delivery-actual-count]').fill('14');
 assert.equal(await modal.locator('[data-delivery-print]').isDisabled(),true,'wrong physical batch count');
 await modal.locator('[data-delivery-actual-count]').fill('4');
 assert.equal(await modal.locator('[data-delivery-print]').isDisabled(),false);
 assert.equal(events.length,6);
 assert.deepEqual(admin.errors,[]);
 await admin.context.close();
 console.log('Local carrier receipts, private preview, returns, confirmed delivery and a protected line passed in three languages.');
}finally{await browser.close()}
