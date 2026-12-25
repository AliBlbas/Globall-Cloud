// Exercise the compiled app against isolated API and camera fixtures. Never writes to a real load.
import assert from 'node:assert/strict';
import {launchStaffBrowser,openLoad,setSiteLanguage,staffPage} from './harness/staff-page.mjs';
import {cargoLoadsMock} from './harness/mock-supabase.mjs';
const browser=await launchStaffBrowser();
const id='7a1f0000-0000-4000-8000-000000000054',code='GC-340-BBAA55667788-C001',other='JTE30000000010';
const shots=process.env.GC_RECEIPT_SHOTS;
let page,stage='receiving',scans=[],busy=false,shipAttempts=0,seen=new Set([other]),fail=false,role='super_admin',sentReason='',record=null,told=3;
function fixture(url,req){
  const view=url.searchParams.get('view');
  const out=cargoLoadsMock(url,req);
  if(view==='load')out.load={...out.load,id,load_code:'54',origin:'dubai',status:stage};
  if(out.can)out.can={...out.can,role,...(role==='warehouse_uae'?{rates:false,money:false,erbil:false,deliver:false,origins:['dubai']}:{})};
  if(view==='loading'){
    const tab=url.searchParams.get('tab');
    const rows=[other,code].map((tracking,n)=>({tracking,gc_code:'GC-340',customer_label:'Fixture',kind:n?'packed':'carrier',
      member_count:n?7:1,item_id:id,...(seen.has(tracking)?{mark:id,scanned_at:'2026-12-21T10:00:00Z',operator:'Fixture 3'}:{})}));
    return {ok:true,board:{status:stage,tab,skip:0,pass:1,expected:2,registered:2,checked:seen.size,held:0,unlabelled:0,problems:0,
      ...(stage!=='receiving'?{departure:'2026-12-21T10:10:00Z',dispatcher:'Dispatch tester',...record}:{}),
      ready:seen.size===2,rows:rows.filter(x=>tab==='issues'?false:tab==='missing'?!x.mark:!!x.mark)}};
  }
  return out;
}
try{
  const ctx=await staffPage(browser,{tab:'loads-dubai',width:390,overrides:{'fn:cargo-loads':fixture}});
  page=ctx.page;
  page.setDefaultTimeout(9000);
  const el=s=>page.locator(s),click=s=>el(s).first().click();
  const shot=async name=>{if(shots)await page.screenshot({path:shots+'/'+name+'.png'});};
  page.on('dialog',dialog=>dialog.accept());
  await page.route('**/functions/v1/cargo-loads**',async route=>{
    const req=route.request();
    if(req.method()!=='POST')return route.fallback();
    const {action,data}=req.postDataJSON();
    const reply=(status,json)=>route.fulfill({status,json,headers:{'access-control-allow-origin':'*'}});
    if(action==='set_load_status'&&data.reason!==undefined){
      assert.equal(data.pass,1);assert.equal(data.status,'shipped');sentReason=data.reason;
      stage='shipped';record={reason:sentReason,held:0};
      return reply(200,{ok:true,load:{id,status:stage},notified:told});
    }
    if(action==='set_load_status'){
      shipAttempts++;
      if(shipAttempts===1){seen.delete(other);return reply(409,{error:'The load changed.',code:'loading_incomplete'});}
      assert.equal(data.pass,1);assert.equal(seen.size,2);
      stage='shipped';return reply(200,{ok:true,load:{id,status:stage},notified:told});
    }
    if(action!=='check_loading'&&action!=='undo_loading')return route.fallback();
    assert.equal(data.load_id,id);assert.equal(data.pass,1);assert(!busy);
    busy=true;
    const t=data.tracking;
    scans.push(t);
    await new Promise(ok=>setTimeout(ok,65));busy=false;
    if(fail){fail=false;return reply(503,{error:'Unavailable'});}
    const result=action==='undo_loading'?'unloaded':seen.has(t)?'duplicate':t==='WRONG123'?'other':t==='INSIDE123'?'inner':t==='HOLD123'?'held':'loaded';
    if(result==='loaded')seen.add(t);
    if(result==='unloaded')seen.delete(t);
    return reply(200,{ok:true,scan:{result,code:t,pass:1,mark:id,checked:seen.size,gc:'GC-340',outer:result==='inner'?code:null}});
  });
  await openLoad(page,id);
  await click('[data-loading-open]');
  await el('[data-ld-list] article').first().waitFor();
  const ship=el('[data-ld-ship]');
  const status=el('[data-ld-status]');
  const scan=async t=>{await el('#gcLdCode').fill(t);await el('#gcLdCode').press('Enter');};
  // The note after a departure: that the load is on its way, and how many customers were told.
  const note=async()=>{const node=el('.toast').last();await node.waitFor();return node.innerText();};
  const awaitText=async word=>page.waitForFunction(w=>document.querySelector('[data-ld-status]')?.innerText.includes(w),word);
  assert.equal(await ship.isDisabled(),true);
  assert((await el('[data-ld-list]').innerText()).includes(code));
  await scan('INSIDE123');await awaitText(code);
  await scan('HOLD123');await awaitText('HOLD123');
  await scan('WRONG123');await awaitText('WRONG123');
  await shot('loading-wrong');
  assert.equal(seen.size,1);
  fail=true;await scan(code);await awaitText(code);assert(await ship.isDisabled());
  await scan(code);await page.waitForFunction(()=>document.querySelector('[data-ld-ship]')?.disabled===false);
  await scan(code);await awaitText('پێشتر');assert.equal(seen.size,2);
  await click('[data-ld-tab="checked"]');await el('[data-ld-undo]').first().waitFor();
  assert((await el('[data-ld-list]').innerText()).includes('Fixture 3'));
  await shot('loading-done');
  await click('[data-ld-undo]');await page.waitForFunction(()=>document.querySelectorAll('[data-ld-undo]').length===1);
  assert.equal(seen.size,1);assert(await ship.isDisabled());
  for(const [lang,width] of [['ar',320],['en',390],['ckb',390]]){
    await page.setViewportSize({width,height:780});
    await setSiteLanguage(page, lang);
    await page.waitForFunction(lang=>document.documentElement.lang===lang,lang);
    await page.waitForTimeout(150);
    assert(await el('[data-loading]').evaluate(e=>e.scrollWidth<=e.clientWidth+2),'no sideways scroll '+lang);
    await shot('loading-'+lang);
  }
  await scan(other);
  await page.waitForFunction(()=>!document.querySelector('[data-ld-ship]').disabled);
  await click('[data-ld-ship]');
  await page.waitForFunction(()=>document.querySelector('[data-ld-state]').innerText.includes('1 / 2'));
  assert.equal(stage,'receiving');assert(await ship.isDisabled());
  await scan(other);await page.waitForFunction(()=>!document.querySelector('[data-ld-ship]').disabled);
  await click('[data-ld-ship]');
  assert.match(await note(),/بار نێردرا بۆ هەولێر.* · کڕیاری ئاگادارکراو: 3$/);
  await el('[data-loading]').waitFor({state:'detached'});
  await el('[data-status="arrived"]').first().waitFor();
  assert.equal(stage,'shipped');
  await click('[data-loading-open]');
  await el('[data-ld-list] article').first().waitFor();
  assert.equal(await el('[data-ld-list] article').count(),2);
  assert.match(await el('[data-ld-state]').innerText(),/Dispatch tester/);
  assert.equal(await el('[data-ld-undo], [data-ld-ship], #gcLdCode').count(),0);
  assert.equal(await el('[data-ld-tab]:visible').count(),0);
  assert.equal(await el('[data-ld-reason]').count(),0,'a full departure shows no reason');

  // A manager can send the load with a written reason. A warehouse account never sees that choice.
  const reopen=async who=>{
    role=who;stage='receiving';record=null;seen=new Set([other]);
    await page.evaluate(()=>window.gcCargoKit.closeModal());
    await openLoad(page,id);
    await click('[data-loading-open]');
    await el('[data-ld-list] article').first().waitFor();
  };
  await reopen('warehouse_uae');
  assert.equal(await el('[data-ld-why]').count(),0,'only managers can send with a reason');
  assert(await ship.isDisabled());
  await reopen('admin');
  const why=el('[data-ld-why]');
  assert(await ship.isDisabled(),'the full-scan button still waits for every scan');
  assert(await why.isVisible());
  assert.equal(await why.locator('textarea').isVisible(),false,'closed until the manager opens it');
  await why.locator('summary').click();
  for(const [lang,width] of [['ar',320],['en',390],['ckb',390]]){
    await page.setViewportSize({width,height:780});
    await setSiteLanguage(page, lang);
    await page.waitForFunction(lang=>document.documentElement.lang===lang,lang);
    await page.waitForTimeout(150);
    assert(await el('[data-loading]').evaluate(e=>e.scrollWidth<=e.clientWidth+2),'no sideways scroll with the reason form '+lang);
    const text=await why.innerText();
    assert.equal(/[A-Za-z]{3}/.test(text),lang==='en',lang+' reason form: '+text);
    if(lang!=='ckb')assert(!/[ەێۆڕڵ]/.test(text),lang+' still has Kurdish: '+text);
    await why.scrollIntoViewIfNeeded();
    await shot('reason-'+lang);
  }
  await why.locator('textarea').fill('  no ');
  await why.locator('button[type="submit"]').click();
  await awaitText('هۆکار');
  assert.equal(sentReason,'','a reason without words is not sent');assert.equal(stage,'receiving');
  await why.locator('textarea').fill('  بارەکە پێشتر   ڕۆیشتووە ');
  await why.locator('button[type="submit"]').click();
  assert.match(await note(),/ئاگادارکراو: 3$/);
  await el('[data-loading]').waitFor({state:'detached'});
  await el('[data-status="arrived"]').first().waitFor();
  assert.equal(sentReason,'بارەکە پێشتر ڕۆیشتووە');
  await click('[data-loading-open]');
  await el('[data-ld-reason]').waitFor();
  assert.match(await el('[data-ld-reason]').innerText(),/بارەکە پێشتر ڕۆیشتووە/);
  assert.match(await el('[data-ld-state]').innerText(),/1 \/ 2/);
  assert.equal(await el('[data-ld-why]').count(),0);
  await shot('reason-record');

  // The same note in the other languages, and without a number when nobody in the load has an account.
  for(const [lang,count,text] of [['ar',2,/أُرسلت الحمولة إلى أربيل.* · العملاء الذين أُبلغوا: 2$/],['en',1,/Load dispatched to Erbil.* · Customers told: 1$/],['ckb',0,/چووە مانیفێست$/]]){
    await reopen('admin');
    await setSiteLanguage(page,lang);
    told=count;
    await why.locator('summary').click();
    await why.locator('textarea').fill('بارەکە پێشتر ڕۆیشتووە');
    await page.evaluate(()=>document.querySelectorAll('.toast').forEach(node=>node.remove()));
    await why.locator('button[type="submit"]').click();
    await el('[data-loading]').waitFor({state:'detached'});
    await page.waitForFunction(source=>new RegExp(source).test([...document.querySelectorAll('.toast')].at(-1)?.innerText.trim()||''),text.source);
    await el('[data-status="arrived"]').first().waitFor();
  }
  assert.deepEqual(ctx.errors,[]);
  console.log('Loading passed: missing, hold, wrong load, inner label, lost response, undo, duplicate, server race, dispatch, a written reason from a manager, how many customers were told, phone in three languages.');
} catch(e){if(page&&shots)await page.screenshot({path:shots+'/loading-failure.png'});throw e;}
finally{await browser.close();}
