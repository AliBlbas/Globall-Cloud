// Exercise the compiled app against isolated API and camera fixtures. Never writes to a real load.
import assert from 'node:assert/strict';
import {launchStaffBrowser,openLoad,setSiteLanguage,staffPage} from './harness/staff-page.mjs';
import {cargoLoadsMock} from './harness/mock-supabase.mjs';
const browser=await launchStaffBrowser();
const id='7a1f0000-0000-4000-8000-000000000054',code='GC-340-BBAA55667788-C001',other='JTE30000000010';
const shots=process.env.GC_RECEIPT_SHOTS;
// The normal way first: a warehouse account, which can send a load only when every carton is scanned.
let page,stage='receiving',scans=[],busy=false,shipAttempts=0,seen=new Set([other]),fail=false,role='warehouse_uae',sentReason='',record=null,counts={},refuse=null,held=null,told=3;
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
      ready:seen.size===2,rows:tab==='issues'?Array.from({length:counts.problems||0},()=>({item_id:id,gc_code:'GC-340',customer_label:'Fixture',item_type:'SHEIN',expected:3,registered:0,boxes:3,issue:'unknown'}))
        :rows.filter(x=>tab==='missing'?!x.mark:!!x.mark),...(stage==='receiving'?counts:{})}};
  }
  return out;
}
try{
  const ctx=await staffPage(browser,{tab:'loads-dubai',width:390,overrides:{'fn:cargo-loads':fixture}});
  page=ctx.page;
  page.setDefaultTimeout(9000);
  const el=s=>page.locator(s),click=s=>el(s).first().click();
  const shot=async name=>{if(shots)await page.screenshot({path:shots+'/'+name+'.png'});};
  const asked=[];
  page.on('dialog',dialog=>{asked.push(dialog.message());return dialog.accept();});
  await page.route('**/functions/v1/cargo-loads**',async route=>{
    const req=route.request();
    if(req.method()!=='POST')return route.fallback();
    const {action,data}=req.postDataJSON();
    const reply=(status,json)=>route.fulfill({status,json,headers:{'access-control-allow-origin':'*'}});
    if(action==='set_load_status'&&data.reason!==undefined){
      assert.equal(data.pass,1);assert.equal(data.status,'shipped');
      if(refuse){const answer=refuse;refuse=null;return answer==='offline'?route.abort('internetdisconnected'):reply(...answer);}
      sentReason=data.reason;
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
    await new Promise(ok=>setTimeout(ok,65));await held;busy=false;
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
  const awaitText=async word=>page.waitForFunction(w=>document.querySelector('[data-ld-status]')?.innerText.includes(w),word);
  // What is left and the button to send stay on the screen, on a small phone too, wherever the window is scrolled.
  const line=el('[data-ld-left]');
  const said=async()=>(await line.innerText()).trim();
  const onScreen=async(what,h)=>{
    for(const top of [0,9999]){
      await el('.gl-modal').evaluate((n,top)=>{n.scrollTop=top;},top);
      const r=await what.evaluate(n=>{const b=n.getBoundingClientRect(),at=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return {top:b.top,bottom:b.bottom,hit:n===at||n.contains(at)};});
      assert(r.top>=0&&r.bottom<=h&&r.hit,'on the screen at '+h+' px, scrolled to '+top+': '+JSON.stringify(r));
    }
    await el('.gl-modal').evaluate(n=>{n.scrollTop=0;});
  };
  const onlyIn=(lang,text)=>assert(!({ar:/[پچڤڕڵۆێەکگژی]/,en:/[\u0600-\u06ff]/}[lang]?.test(text)),lang+' still has Kurdish: '+text);
  const wide=async what=>assert(await what.evaluate(n=>n.offsetWidth>=n.parentElement.clientWidth-1),'the button is as wide as the window');
  assert.match(await el('#glModalTitle').innerText(),/پشکنین و ناردن بۆ هەولێر/);
  assert.equal(await ship.innerText(),'ناردن بۆ هەولێر');
  assert.equal(await ship.isDisabled(),true);
  assert.match(await said(),/1 کارتۆن ماوە سکان بکرێت/);
  assert.match(await said(),/بەڕێوەبەر/,'a warehouse account reads who can send the load without the scans');
  assert.deepEqual(await el('[data-ld-tab]:visible').allInnerTexts(),['سکان نەکراو 1','بارکراو 1'],'the lists carry their numbers, and an empty list of problems is not shown');
  for(const [w,h] of [[320,568],[390,844]]){await page.setViewportSize({width:w,height:h});await onScreen(ship,h);await onScreen(line,h);await wide(ship);}
  assert((await el('[data-ld-list]').innerText()).includes(code));
  await scan('INSIDE123');await awaitText(code);
  await scan('HOLD123');await awaitText('HOLD123');
  await scan('WRONG123');await awaitText('WRONG123');
  await shot('loading-wrong');
  assert.equal(seen.size,1);
  fail=true;await scan(code);await awaitText(code);assert(await ship.isDisabled());
  await scan(code);await page.waitForFunction(()=>document.querySelector('[data-ld-ship]')?.disabled===false);
  assert.equal(await said(),'هەموو کارتۆنەکان بارکران. بارەکە ئامادەی ناردنە.');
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
    const text=(await el('#glModalTitle').innerText())+(await el('.gcld-tabs').innerText())+(await el('[data-ld-foot]').innerText());
    onlyIn(lang,text);
    assert.match(text,{ar:/الكراتين المتبقية للمسح: 1/,en:/Cartons left to scan: 1/,ckb:/1 کارتۆن ماوە سکان بکرێت/}[lang]);
    await onScreen(ship,780);
    await shot('loading-'+lang);
  }
  await scan(other);
  await page.waitForFunction(()=>!document.querySelector('[data-ld-ship]').disabled);
  await click('[data-ld-ship]');
  await page.waitForFunction(()=>document.querySelector('[data-ld-state]').innerText.includes('1 / 2'));
  assert.equal(stage,'receiving');assert(await ship.isDisabled());
  await scan(other);await page.waitForFunction(()=>!document.querySelector('[data-ld-ship]').disabled);
  await click('[data-ld-ship]');
  await el('[data-loading]').waitFor({state:'detached'});
  await el('[data-status="arrived"]').first().waitFor();
  assert.equal(stage,'shipped');
  // The note after a departure: that the load is on its way, and how many customers were told.
  const note=async()=>{const node=el('.toast').last();await node.waitFor();return node.innerText();};
  assert.match(await note(),/بار نێردرا بۆ هەولێر.* · کڕیاری ئاگادارکراو: 3$/);
  const departures=()=>asked.filter(x=>/بنێردرێت بۆ هەولێر؟/.test(x));
  assert.equal(departures().length,2,'one question before every departure');
  assert(departures().every(x=>x.endsWith('\n54 · 2/2')),JSON.stringify(asked));
  // After the departure the record is one of the tools under "More" on a phone.
  const openRecord=async()=>{await click('[data-work-load] > .ws-more-tools');await click('[data-loading-open]');};
  await openRecord();
  await el('[data-ld-list] article').first().waitFor();
  assert.equal(await el('[data-ld-list] article').count(),2);
  assert.match(await el('[data-ld-state]').innerText(),/Dispatch tester/);
  assert.equal(await el('[data-ld-undo], [data-ld-ship], #gcLdCode').count(),0);
  assert.equal(await el('[data-ld-tab]:visible').count(),0);
  assert.equal(await el('[data-ld-reason]').count(),0,'a full departure shows no reason');

  // A manager can send the load without all scans, with a reason. A warehouse account never gets that page.
  const reopen=async(who,scanned=[other],more={})=>{
    role=who;stage='receiving';record=null;seen=new Set(scanned);counts=more;sentReason='';
    await page.evaluate(()=>window.gcCargoKit.closeModal());
    await openLoad(page,id);
    await click('[data-loading-open]');
    await page.waitForFunction(()=>document.querySelector('[data-ld-foot]')?.hidden===false);
  };
  const why=el('[data-ld-why]'),submit=el('[data-ld-send]'),back=el('[data-ld-back]'),own=el('[data-ld-own]'),scanning=['[data-ld-state]','#gcLdCode','.gcld-tabs','[data-ld-list]','[data-ld-refresh]'];
  const pick=label=>why.locator('label',{hasText:label}).click();
  await reopen('warehouse_uae');
  assert.equal(await why.count(),0,'only managers can send with a reason');
  assert(await ship.isDisabled());
  await reopen('admin');
  assert.equal(await ship.isDisabled(),false,'the button of a manager is never a dead end');
  assert(!/بەڕێوەبەر/.test(await said()));
  assert.equal(await why.isVisible(),false);assert.equal(await submit.isVisible(),false);
  await scan('WRONG123');await awaitText('WRONG123');
  await page.waitForFunction(()=>!document.querySelector('[data-ld-ship]').disabled);
  await ship.click();
  await why.waitFor();
  assert.equal(await status.isVisible(),false,'an old alert is not about the reason');
  assert.equal(await page.evaluate(()=>document.activeElement?.id),'gcLdWhyTitle','a screen reader starts at the title');
  assert.equal(stage,'receiving','the first press only opens the page of the reason');
  assert.equal(await why.locator('h3').innerText(),'1 کارتۆن سکان نەکراون');
  assert.deepEqual((await why.locator('label').allInnerTexts()).map(x=>x.trim()),['بارەکە پێشتر ڕۆیشتووە','هەموو کارتۆنەکان بارکراون، بەڵام سکان نەکراون','بارکۆدی هەندێک کارتۆن ناخوێندرێتەوە','هۆکارێکی تر']);
  assert.equal(await why.locator(':checked').count(),0,'nothing is chosen beforehand');
  assert(await why.locator('input').evaluateAll(n=>n.every(x=>getComputedStyle(x).appearance!=='none'&&x.offsetWidth>=18&&x.offsetHeight>=18)),'the circles can be seen');
  assert.equal(await said(),'هۆکارەکە هەڵبژێرە.','the line at the foot says what is missing here too');
  for(const x of scanning)assert.equal(await el(x).isVisible(),false,x+' is away while a reason is chosen');
  assert.equal(await el('#gcLdCode').isDisabled(),true,'a scanner writes nowhere');
  assert.equal(await own.isVisible(),false);
  for(const [lang,width,h] of [['ar',320,568],['en',390,780],['ckb',390,780]]){
    await page.setViewportSize({width,height:h});
    await setSiteLanguage(page, lang);
    await page.waitForTimeout(150);
    assert(await el('[data-loading]').evaluate(e=>e.scrollWidth<=e.clientWidth+2),'no sideways scroll with the reasons '+lang);
    const text=(await why.innerText())+(await el('[data-ld-foot]').innerText());
    assert.equal(/[A-Za-z]{3}/.test(text),lang==='en',lang+' reasons: '+text);
    onlyIn(lang,text);
    assert(await why.locator('label').evaluateAll(n=>n.every(x=>x.offsetHeight>=44)),'big enough for a thumb');
    for(const x of [submit,back,line])await onScreen(x,h);
    await wide(submit);await wide(back);
    await shot('reason-'+lang);
  }
  assert.equal(await el('.gcld-foot .gcld-miss').count(),0);
  await submit.click();
  await el('.gcld-foot .gcld-miss').waitFor();
  assert.equal(stage,'receiving','not without a reason');assert.equal(sentReason,'');
  assert.equal(await why.locator('input').first().evaluate(n=>n===document.activeElement),true,'the keyboard starts at the reasons');
  // Back to scanning: the scan field works again and the choice is gone.
  await pick('بارەکە پێشتر ڕۆیشتووە');
  assert.equal(await said(),'ناوت، کات و هۆکارەکە لە تۆماری بارەکەدا دەمێننەوە.');
  assert.equal(await el('.gcld-foot .gcld-miss').count(),0);
  // A barcode scanner types the code and Enter wherever the cursor is. That must never send the load.
  await why.locator('input').first().focus();
  await page.keyboard.type(code);await page.keyboard.press('Enter');await page.waitForTimeout(150);
  assert.equal(sentReason,'','a scanner does not send the load');assert.equal(stage,'receiving');
  assert(await why.locator('input').first().isChecked());
  // The field is ready for a handheld scanner, but not within the tap: an iPhone would open its keyboard over the button.
  assert.equal(await page.evaluate(()=>{document.querySelector('[data-ld-back]').click();return document.activeElement?.id==='gcLdCode';}),false);
  await page.waitForFunction(()=>document.activeElement?.id==='gcLdCode');
  assert.equal(await why.isVisible(),false);assert.equal(await submit.isVisible(),false);assert(await ship.isVisible());
  await page.waitForFunction(()=>!document.querySelector('#gcLdCode').disabled);
  await ship.click();
  assert.equal(await why.locator(':checked').count(),0);
  // Own words: five letters at least, sent without the extra spaces. They stay as they were written in every language,
  // also when the page itself uses the same words.
  const writing=()=>document.activeElement?.matches('[data-ld-own]')===true;
  assert.equal(await page.evaluate(()=>{document.querySelector('[data-ld-why] [value=own]').click();return document.activeElement?.matches('[data-ld-own]');}),true,'within the tap, or a phone shows no keyboard');
  await pick('بارەکە پێشتر ڕۆیشتووە');
  await own.waitFor({state:'hidden'});
  await pick('هۆکارێکی تر');
  await own.waitFor();
  await page.waitForFunction(writing);
  assert.match(await said(),/5 پیت/);
  await own.fill('  no ');
  await submit.click();
  await el('.gcld-foot .gcld-miss',{hasText:'5'}).waitFor();
  assert.equal(sentReason,'','a reason without words is not sent');assert.equal(stage,'receiving');
  await own.fill('  گەیشتە   هەولێر ');
  assert.equal(await said(),'ناوت، کات و هۆکارەکە لە تۆماری بارەکەدا دەمێننەوە.');
  // The load changed meanwhile: nothing is lost, the manager can press again.
  refuse=[409,{error:'The load changed.',code:'loading_changed'}];
  await submit.click();
  await awaitText('گۆڕاوە');
  await page.waitForFunction(()=>!document.querySelector('[data-ld-send]').disabled);
  assert.equal(await own.inputValue(),'  گەیشتە   هەولێر ');
  await page.evaluate(()=>document.querySelectorAll('.toast').forEach(node=>node.remove()));
  await submit.click();
  assert.match(await note(),/ئاگادارکراو: 3$/);
  await el('[data-loading]').waitFor({state:'detached'});
  await el('[data-status="arrived"]').first().waitFor();
  assert.equal(sentReason,'گەیشتە هەولێر');
  await openRecord();
  await el('[data-ld-reason]').waitFor();
  assert.match(await el('#glModalTitle').innerText(),/تۆماری بارکردن/);
  assert.match(await el('[data-ld-reason]').innerText(),/گەیشتە هەولێر/);
  assert.match(await el('[data-ld-state]').innerText(),/1 \/ 2/);
  assert.equal(await el('[data-ld-why],[data-ld-foot],[data-ld-ship]').count(),0);
  await setSiteLanguage(page,'en');
  assert.match(await el('[data-ld-reason]').innerText(),/گەیشتە هەولێر/,'own words are never translated');
  await shot('reason-record');
  await setSiteLanguage(page,'ckb');
  // A ready reason: three presses from the page of the load, and everybody reads it in their own language.
  await reopen('super_admin');
  await ship.click();await pick('هەموو کارتۆنەکان بارکراون');await submit.click();
  await el('[data-loading]').waitFor({state:'detached'});
  assert.equal(sentReason,'هەموو کارتۆنەکان بارکراون، بەڵام سکان نەکراون');
  await el('[data-status="arrived"]').first().waitFor();
  await openRecord();
  await el('[data-ld-reason]').waitFor();
  await setSiteLanguage(page,'en');
  assert.match(await el('[data-ld-reason]').innerText(),/Every carton is loaded, but not scanned/);
  await setSiteLanguage(page,'ckb');
  // The same note in the other languages, and without a number when nobody in the load has an account.
  for(const [lang,count,text] of [['ar',2,/أُرسلت الحمولة إلى أربيل.* · العملاء الذين أُبلغوا: 2$/],['en',1,/Load dispatched to Erbil.* · Customers told: 1$/],['ckb',0,/چووە مانیفێست$/]]){
    await reopen('admin');
    await setSiteLanguage(page,lang);
    told=count;
    await ship.click();await why.locator('label').first().click();
    await page.evaluate(()=>document.querySelectorAll('.toast').forEach(node=>node.remove()));
    await submit.click();
    await el('[data-loading]').waitFor({state:'detached'});
    await page.waitForFunction(source=>new RegExp(source).test([...document.querySelectorAll('.toast')].at(-1)?.innerText.trim()||''),text.source);
    await el('[data-status="arrived"]').first().waitFor();
  }
  // Lines to fix and cartons on hold are named with their numbers, and the list of problems appears.
  await reopen('admin',[other,code],{ready:false,problems:2,held:1});
  assert.match(await said(),/2 ڕیز پێویستی بە چارەسەرە[^]*1 کارتۆن ڕاگیراوە/);
  assert(!/سکان بکرێت/.test(await said()));
  assert.deepEqual(await el('[data-ld-tab]:visible').allInnerTexts(),['سکان نەکراو 0','بارکراو 2','پێویستی بە چارەسەرە 2']);
  await click('[data-ld-tab="issues"]');await page.waitForFunction(()=>document.querySelectorAll('[data-ld-item]').length===2);
  await ship.click();
  assert.equal(await why.locator('h3').innerText(),'2 ڕیز پێویستی بە چارەسەرە');
  // Somebody else scans the rest while the reasons are open: the page goes back to the normal way.
  await back.click();
  await reopen('admin');
  await ship.click();await why.waitFor();
  seen.add(code);
  refuse=[409,{error:'The load changed.',code:'loading_changed'}];
  await pick('بارەکە پێشتر ڕۆیشتووە');await submit.click();
  await why.waitFor({state:'hidden'});
  assert.equal(await said(),'هەموو کارتۆنەکان بارکران. بارەکە ئامادەی ناردنە.');
  assert(await ship.isEnabled());
  // Somebody else sent the load meanwhile: the record is shown, nothing can be sent twice.
  await reopen('admin');
  await ship.click();await pick('بارەکە پێشتر ڕۆیشتووە');
  stage='shipped';record={reason:'بارکۆدی هەندێک کارتۆن ناخوێندرێتەوە',held:0};
  refuse=[409,{error:'The load changed.',code:'loading_changed'}];
  await submit.click();
  await el('[data-ld-reason]').waitFor();
  await awaitText('گۆڕاوە');
  assert.equal(await el('[data-ld-foot]').isVisible(),false);assert.equal(await why.isVisible(),false);assert(await el('[data-ld-list]').isVisible());
  // No connection: it says so, keeps the choice and the load stays where it is.
  await reopen('admin');
  await ship.click();await pick('بارەکە پێشتر ڕۆیشتووە');
  refuse='offline';
  await submit.click();
  await awaitText('ئینتەرنێت');
  assert.equal(stage,'receiving');
  await page.waitForFunction(()=>!document.querySelector('[data-ld-send]').disabled);
  assert(await why.locator('input').first().isChecked());
  // A scan is on its way: the numbers are not known yet, so the button waits for the answer.
  await reopen('admin');
  assert(await ship.isEnabled());
  let answer;held=new Promise(ok=>{answer=ok;});
  await scan(code);
  await page.waitForFunction(()=>document.querySelector('[data-ld-ship]').disabled);
  await page.waitForTimeout(200);
  assert(await ship.isDisabled(),'not while a scan is on its way');
  held=null;answer();
  await page.waitForFunction(()=>!document.querySelector('[data-ld-ship]').disabled);
  assert.equal(await said(),'هەموو کارتۆنەکان بارکران. بارەکە ئامادەی ناردنە.');
  assert.equal(departures().length,2,'a reason is question enough');
  // An empty load cannot leave.
  await reopen('admin',[],{expected:0,registered:0,checked:0,ready:false,rows:[]});
  assert.equal(await said(),'هیچ کاڵایەک لەم بارەدا نییە.');
  assert(await ship.isDisabled());
  assert.deepEqual(ctx.errors,[]);
  console.log('Loading passed: missing, hold, wrong load, inner label, lost response, undo, duplicate, server race, dispatch, what is left and the button always on the screen, a reason from a manager, how many customers were told, phone in three languages.');
} catch(e){if(page&&shots)await page.screenshot({path:shots+'/loading-failure.png'});throw e;}
finally{await browser.close();}
