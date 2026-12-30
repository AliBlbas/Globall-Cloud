// Every account and request is synthetic. Only static assets may leave the harness.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {launchStaffBrowser,setSiteLanguage,staffPage} from './harness/staff-page.mjs';
import {staffProfile} from './harness/mock-supabase.mjs';
const browser=await launchStaffBrowser();
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const item=id(101),ticket=id(213),at='2026-12-19T01:02:03Z';
let leg=null,proof=null,request=ticket,pin=false;
const events=[];
let changed=false;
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
      address:changed?'New address':'Test building <test>',customer_pays:true,at};
    return {ok:true,available:true,item,version:'a'.repeat(64),current,local_delivery:leg,history:[],
      code:'51',name:'Sample',goods:'Items',gc:'GC-907',expected:1,scanned:1,lines:1,ready:leg?.state!=='carrier',
      assigned:leg?.state==='carrier',manifest:leg?.state==='returned'?null:{ready:true,version:'b'.repeat(64),
        lines:[{item,goods:'Items <test>',load:'51',protected:pin}]}};
  }
  if(action==='iraq_event'){
    assert.ok(!('amount' in d)&&!('phone' in d)&&!('batch' in d)&&!('count' in d));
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
 // Reproduce a cached Pages error on the exact script URL, including a
 // separate failure of the artwork dependency. No operation may be replayed.
 const attempts=new Map();
 await p.route(/\/app\/iraq-label(?:s|-art)\.js\?/,async route=>{
   const req=route.request(),u=new URL(req.url());
   assert.equal(req.method(),'GET');
   assert.equal(u.origin,new URL(p.url()).origin);
   const key=u.pathname;
   if(!attempts.has(key))attempts.set(key,[]);
   attempts.get(key).push(u.search);
   if(u.searchParams.get('gc_asset_retry')==='1')return route.fallback();
   return route.fulfill({status:key.endsWith('labels.js')?404:503,contentType:'text/html',body:'Deployment Not Found'});
 });
 await p.waitForFunction(()=>typeof window.GCTools?.importTool==='function');
 assert.equal(await p.evaluate(async()=>{
   for(const src of ['https://example.invalid/app/iraq-labels.js?v=x','/api/ready','/app/iraq-labels.js?v=x&other=1']){
     try{await window.GCTools.importTool(src);return false}catch(e){if(e.message!=='invalid')return false}
   }
   return true;
 }),true);
 const host=p.locator('dialog[open][data-work=erbil-requests]');
 const q=s=>host.locator(s),field=k=>q('[name="'+k+'"]');
 const wait=async()=>q('.gb-body:not([aria-busy]) [data-work-refresh]').waitFor();
 async function check(label){
   const overflow=await host.locator('form,button,.gce-check,.gce-current,.gce-meta,.gce-leg,.gce-log-find,[data-label-editor],.gci-preview,input,select').evaluateAll(list=>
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
 await p.evaluate(()=>{
   window.printLog=[];
   window.print=()=>{
     const rows=[...document.querySelectorAll('#gciThermalSheet svg')];
     window.printLog.push(rows.map(svg=>({code:svg.getAttribute('aria-label'),text:svg.textContent})));
     window.dispatchEvent(new Event('afterprint'));
   };
 });
 const log=()=>p.evaluate(()=>window.printLog);
 async function labels(lang){
   const prior=events.length,printed=(await log()).length;
   await q('[data-label-open]').click();
   const art=q('[data-label-art] svg'),print=q('[data-label-print]');
   await art.waitFor();
   assert.equal(await field('count').inputValue(),'1');
   assert.ok(await host.evaluate(dialog=>{
     const header=dialog.querySelector('header').getBoundingClientRect();
     return header.top>=dialog.getBoundingClientRect().top-1&&header.bottom<=window.innerHeight;
   }),'the shipping label never pushes the close control offscreen');
   assert.equal(await art.getAttribute('width'),'100mm');
   assert.equal(await art.getAttribute('height'),'150mm');
   const original=await art.getAttribute('aria-label');
   assert.match(original,/^GC-907-B[A-F0-9]{10}-C001$/);
   assert.doesNotMatch(await art.textContent(),/USD|IQD/);
   assert.equal(await host.locator('test').count(),0);
   await field('count').fill('0');assert.ok(await print.isDisabled());
   await field('count').fill('۴');
   await q('[data-label-editor] summary').click();
   await field('phone').fill('07500000000');assert.ok(await print.isDisabled());
   await field('phone').fill('٠٧٥٠٠٠٠٠٠٠١');
   await field('batch').fill('bad');assert.ok(await print.isDisabled());
   await field('batch').fill('b۰۲');
   await q('[data-label-editor] summary').click();
   await field('currency').selectOption('IQD');
   await field('amount').fill('1.25');assert.ok(await print.isDisabled());
   await field('amount').fill('١٢٬٥٠٠');assert.match(await art.textContent(),/12,500 IQD/);
   await field('currency').selectOption('USD');
   assert.equal(await field('amount').inputValue(),'');
   await field('amount').fill('۳٫۲۵');assert.ok(await print.isDisabled());
   await field('fx').fill('١٥١٠');
   assert.match(await art.textContent(),/4,908 IQD/);
   assert.match(await art.textContent(),/3\.25 USD/);
   assert.match(await art.textContent(),/07500000001/);
   // Fractional dinars are valid for a rate, never for the amount to collect.
   const rate=field('fx'),pdf=q('[data-label-pdf]');
   assert.equal(await rate.getAttribute('inputmode'),'decimal');
   for(const [usd,fx,total] of [
     ['1','1687.49','1,687'],['1','1687.50','1,688'],['0.01','۱۶۵۰٫۰۰','17'],
     ['2','1,687','3,374'],['2','١٬٦٨٧٫٥','3,375'],['100','1687,50','168,750'],
     ['100','1,687.50','168,750'],['100','1687.5','168,750']
   ]){
     await field('amount').fill(usd);
     await rate.fill(fx);
     assert.equal(await q('[data-collect] strong').textContent(),total+' IQD',fx);
     assert.ok(await print.isEnabled()&&await pdf.isEnabled(),fx);
   }
   for(const invalid of ['','0','1,68','16,87.5','1687.','1687.501','1,687,50','168,750','١٦٨٬٧٥٠','168750','1e3','-1687']){
     await rate.fill(invalid);
     assert.ok(await print.isDisabled()&&await pdf.isDisabled(),invalid);
     assert.equal(await rate.getAttribute('aria-invalid'),'true');
     assert.equal(await art.count(),0);
     assert.ok(await q('[data-collect]').isHidden());
   }
   await field('amount').fill('٩٩٩٩٩٩٩٫٩٩');
   await rate.fill('99,999.99');
   assert.ok(await print.isDisabled()&&await pdf.isDisabled());
   await field('currency').selectOption('IQD');
   await field('amount').fill('۳۰۰۰');
   assert.ok(await q('[data-hundred]').isHidden());
   assert.equal(await q('[data-collect] strong').textContent(),'3,000 IQD');
   await field('currency').selectOption('USD');
   assert.equal(await rate.inputValue(),'');
   await field('amount').fill('١٠٠');
   await rate.fill('١٦٨٧٫٥');
   assert.match(await art.textContent(),/168,750 IQD/);
   assert.match(await art.textContent(),/100\.00 USD/);
   assert.equal(await q('[data-hundred]').textContent(),'100 USD = 168,750 IQD');
   await check(lang+'-labels');
   await print.click();
   await p.waitForFunction(n=>window.printLog.length===n,printed+1);
   const pages=(await log()).at(-1);
   assert.deepEqual(pages.map(x=>x.code),[1,2,3,4].map(i=>'GC-907-B02-C00'+i));
   assert.deepEqual(pages.map(x=>/USD|IQD/.test(x.text)),[true,false,false,false]);
   assert.match(pages[0].text,/168,750 IQD/);
   // An iPhone reports the end of printing while its print window is still open and draws the page again when the paper
   // is changed there: the labels stay, unseen, until the page is touched.
   await p.waitForTimeout(700);
   assert.equal(await p.locator('html.gci-printing #gciThermalSheet').count(),1);
   assert.equal(await p.locator('#gciThermalSheet').isVisible(),false);
   await p.emulateMedia({media:'print'});
   assert.deepEqual(await p.evaluate(()=>[...document.body.children].filter(n=>n.getBoundingClientRect().height).map(n=>n.id||n.tagName)),['gciThermalSheet']);
   await p.emulateMedia({media:'screen'});
   await q('[data-label-next]').click();
   assert.equal(await p.locator('#gciThermalSheet,html.gci-printing').count(),0);
   await field('one').check();
   await print.click();await p.waitForFunction(n=>window.printLog.length===n,printed+2);
   assert.deepEqual((await log()).at(-1),[pages[1]]);
   // A second print straight after the first does not carry the labels of the first.
   await q('[data-label-print]:enabled').waitFor();await print.evaluate(b=>b.click());
   await p.waitForFunction(n=>window.printLog.length===n,printed+3);
   assert.deepEqual((await log()).at(-1),[pages[1]]);
   if(lang==='ckb'){
     await field('one').uncheck();
     const saved=p.waitForEvent('download',{timeout:25000});
     await q('[data-label-pdf]').click();
     const file=await readFile(await (await saved).path());
     assert.equal(file.subarray(0,5).toString(),'%PDF-');
     assert.equal(file.subarray(-6).toString().trim(),'%%EOF');
     assert.equal(file.toString('latin1').match(/\/Type \/Page\b/g)?.length,4);
   }
   changed=true;
   await print.click();await q('[data-label-status][role=alert]').waitFor();
   assert.equal((await log()).length,printed+3);
   assert.ok(await print.isDisabled());
   changed=false;
   assert.equal(events.length,prior);
 }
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
   await labels(lang);
   await q('[data-iraq=send]').click();await wait();await check(lang+'-send');
   await field('carrier').fill('Example <test>');await field('confirmed').check();
   await field('tracking').fill('abc-١٢٣۴');
   assert.equal(await field('confirmed').isChecked(),false);
   await q('[data-label-open]').click();await q('[data-label-art] svg').waitFor();
   assert.equal(await field('tracking').inputValue(),'abc-١٢٣۴');
   assert.equal(await field('count').inputValue(),'۴');
   await q('[data-label-open]').click();
   await commit();await check(lang+'-sent');
   pin=lang==='ar';
   await q('[data-local-detail]').click();await wait();
   assert.equal(await q('[data-gce-handover],[data-choice-edit]').count(),0);
   await q('[data-label-open]').click();await q('[data-label-art] svg').waitFor();
   assert.ok(await field('one').isChecked());
   await q('[data-label-open]').click();
   await q('[data-gce-slip]').click();await q('img[data-proof]').waitFor();
   await check(lang+'-tracking');
   await q('[data-iraq="'+kind+'"]').click();await wait();
   await check(lang+'-'+kind);
   assert.equal(await q('[data-label-open]').count(),0);
   await field('note').fill('Test value');
   if(pin){await field('item').selectOption(item);await field('pin').fill('٠١٢٣٤٥٦٧')}
   await commit();assert.equal(events.at(-1).kind,kind);
   await check(lang+'-closed');
   await q('[data-gb-close]').click();await host.waitFor({state:'detached'});
 }
 assert.equal(events.length,6);assert.deepEqual(errors,[]);
 for(const file of ['iraq-labels','iraq-label-art']){
   const requests=attempts.get('/app/'+file+'.js');
   assert.match(requests[0],/^\?v=[a-f0-9]{16}$/);
   assert.deepEqual(requests,[requests[0],requests[0]+'&gc_asset_retry=1']);
 }
 await context.close();
 console.log('Thermal labels, COD on carton one, PDF, receipts, returns, confirmed delivery and a protected line passed in three languages.');
}finally{await browser.close()}
