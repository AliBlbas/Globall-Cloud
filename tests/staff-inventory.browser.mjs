import assert from 'node:assert/strict';
import {launchStaffBrowser,setSiteLanguage,staffPage} from './harness/staff-page.mjs';
import {staffProfile} from './harness/mock-supabase.mjs';
const browser=await launchStaffBrowser();
const parcel='12345678-2222-4333-8444-555555555555',day='2026-12-07',when=day+'T11:23:00Z',tracking='49000000000101';
const item={parcel_id:parcel,tracking,gc_code:'GC-340',load_code:'LOAD-A',days:40,received:day,bin:null};
const called=[],writes=[],events=[],seen=new Set();
let rows=[],closed=false,photo;
const service=(_,req)=>{
 if(req.method()==='GET')return {ok:true,count:0};
 const {action,data:d}=req.postDataJSON();
 called.push(action);let ok=true;
 if(action==='stock'){
   const m={id:parcel,kind:d.kind,closed:closed?when:null,started:when,can_finish:!closed,expected:1,
     total:seen.size,missing:seen.has(tracking)?0:1,matched:seen.has(tracking)?1:0,extra:seen.has('OTHER-001')?1:0};
   const single=d.tab==='unit',home=!d.tab||['stock','old','issues','no_bin','unclaimed'].includes(d.tab),runs=d.tab==='sessions';
   return {ok,kind:d.kind||'carrier',depot:d.depot||'dubai',depots:['dubai','china','hawler','usa'],page:0,more:false,
     tab:d.tab||'stock',days:d.days||30,meta:single?item:home?{total:1,no_bin:1,issues:0,old:1,unclaimed:0}:runs?{}:m,
     rows:single||d.tab==='log'?events:home?[item]:runs?rows:Array.from(seen,t=>({tracking:t,matched:t===tracking,created_at:when,full_name:'TEST'}))};
 }
 if(['stock_event','stocktake'].includes(action)){
   writes.push(d);
   if(d.event==='scan'){
     const duplicate=seen.has(d.tracking);seen.add(d.tracking);
     return {ok,saved:d.key,duplicate,match:d.tracking===tracking,tracking:d.tracking};
   }
   if(d.event==='begin')rows=[{id:d.key,full_name:'Test',created_at:when,bin:d.bin}];
   else if(d.event==='finish')closed=true;
   else if(d.kind==='move'){item.bin=d.bin;item.movement_id=d.key}
   else if(d.kind==='damage'){photo=d.photo;item.condition='damage';item.condition_id=d.key;events.push({id:d.key,has_photo:true,kind:'damage',reason:d.reason,created_at:when})}
   return {ok,run:d.key,saved:d.key};
 }
 if(action==='stock_photo')return {ok,image:'data:image/jpeg;base64,'+photo};
 return {ok:true};
};
try{
 const {page:p,context,errors}=await staffPage(browser,{tab:'loads-dubai',width:390,overrides:{'fn:business-controls':service}});
 p.setDefaultTimeout(14500);
 const show=b=>p.locator('[data-tool="'+b+'"]').first().click();
 await p.locator('.ws-more-tools').click();
 await show('inventory');
 const dialog=p.locator('dialog.gc-task[open]'),q=s=>dialog.locator(s);
 const ready=()=>q('.gb-body:not([aria-busy]) [data-work-refresh]').waitFor();
 const go=async s=>{await q(s).first().click();await ready()};
 const fill=(n,v)=>q('[name="'+n+'"]').first().fill(v);
 const post=async s=>{const old=await q(s).elementHandle();await q(s+' button[type=submit]').click();await p.waitForFunction(f=>!f.isConnected,old);await ready()};
 const fit=async label=>{
   assert.deepEqual(await q('.gb-body,.gb-tools,.gb-cell,.gb-sheet,.gb-grid,.gb-form,.gb-samples,.gb-samples>div,button').evaluateAll(els=>
    els.filter(x=>x.clientWidth>0&&x.scrollWidth>x.clientWidth+2).map(x=>[x.className,x.scrollWidth,x.clientWidth])),[],label);
 };
 const setLang=async(lang,width)=>{
   await p.setViewportSize({width,height:820});await setSiteLanguage(p,lang);
   assert.equal(await dialog.getAttribute('dir'),lang==='en'?'ltr':'rtl');
 };
 await ready();
 for(const [lang,width] of [['ckb',320],['ar',390],['en',1280]]){
   await setLang(lang,width);await fit('home '+lang);
   assert.match(await dialog.innerText(),/GC-340/);
   if(process.env.GC_PROOF)await dialog.screenshot({path:process.env.GC_PROOF+'-stock-'+lang+'.png'});
 }
 await go('[data-unit]');await q('[data-move] [name=bin]').fill('R1-04');
 await setLang('ar',320);await fit('unit');
 await post('[data-move]');assert.equal(writes[0].bin,'R1-04');
 await q('[data-issue] [name=kind]').selectOption('damage');
 await q('[data-issue] [name=reason]').fill('Broken wrapper');
 await q('[data-issue] button[type=submit]').click();assert.equal(writes.length,1);
 const bytes=await p.evaluate(()=>{
   const c=document.createElement('canvas'),g=c.getContext('2d');
   c.width=150;c.height=92;g.fillStyle='navy';g.fillRect(0,0,150,92);g.fillStyle='white';g.fillText('SAMPLE',6,19);
   return c.toDataURL('image/png').split(',')[1];
 });
 await q('[data-picture] input').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(bytes,'base64')});
 await post('[data-issue]');
 assert.match(photo,/^\/9j/);assert.equal(writes[1].move,writes[0].key);
 await q('[data-photo]').click();await q('img[data-proof]').waitFor();
 assert.equal(await q('img[data-proof]').evaluate(img=>img.naturalWidth),150);await fit('photo');
 if(process.env.GC_JPEG_FIXTURE){
   const {writeFile}=await import('node:fs/promises');
   await writeFile(process.env.GC_JPEG_FIXTURE,photo);
 }
 await go('[data-back]');await go('[data-list=log]');await fit('archive');assert.match(await dialog.innerText(),/Broken wrapper/);
 await go('[data-list=stock]');await go('[data-list=sessions]');await fit('sessions');
 await fill('bin','R1-04');await post('[data-start]');
 await setLang('en',320);await fit('count');
 for(const code of [tracking,tracking,'OTHER-001']){
   await fill('tracking',code);await post('[data-scan]');await q('[data-last] .gb-info').waitFor();
 }
 assert.equal(seen.size,2);assert.match(await dialog.innerText(),/Extra/);
 await q('summary').click();
 assert.equal(await q('[data-finish]').evaluate(f=>f.checkValidity()),false);
 await q('[data-finish] [name=reason]').fill('Recheck one parcel');await post('[data-finish]');
 assert.ok(closed);assert.equal(writes.at(-1).total,2);assert.equal(await q('[data-scan]').count(),0);
 await q('[data-gb-close]').click();await show('scan-test');await ready();
 const hid=q('[data-hid-test]'), reader=hid.locator('input'), received=hid.locator('[data-hid-feedback]');
 const beforeTrial=called.length;
 await p.addScriptTag({url:'/vendor/zxing-browser-0.2.1.min.js'});
 for(const [lang,width,success] of [['ckb',320,'کۆدەکە بە تەواوی گەیشت'],['ar',390,'تم استلام الرمز كاملاً'],['en',1280,'Complete code received']]){
   await setLang(lang,width);
   await hid.locator('summary').click();
   await reader.waitFor();
   await hid.locator('canvas').nth(1).waitFor();
   assert.equal(await q('[data-trial]').isVisible(),false);
   assert.ok(await reader.evaluate(el=>document.activeElement===el));
   const read=await hid.locator('canvas').evaluateAll(els=>els.map(el=>{
     const engine=new window.ZXingBrowser.BrowserMultiFormatReader();
     return engine.decodeFromCanvas(el).getText();
   }));
   assert.deepEqual(read,['TEST-128','TEST-QR']);
   await reader.fill('PRIVATE-UNEXPECTED');await reader.press('Enter');
   assert.equal(await reader.inputValue(),'');
   assert.ok(!(await hid.innerText()).includes('PRIVATE-UNEXPECTED'));
   assert.ok(!(await received.textContent()).includes(success));
   await reader.fill('TEST-QR');await reader.press('Tab');
   assert.equal(await received.textContent(),success+' · TEST-QR');
   await reader.evaluate(el=>{
     for(const ch of 'TEST-128'){
       const code=/[A-Z]/.test(ch)?'Key'+ch:ch==='-'?'Minus':'Digit'+ch;
       el.dispatchEvent(new KeyboardEvent('keydown',{key:'ک',code,bubbles:true,cancelable:true}));
     }
   });
   await received.filter({hasText:'TEST-128'}).waitFor();
   assert.equal(await received.textContent(),success+' · TEST-128');
   assert.equal(await reader.inputValue(),'');
   await fit('reader '+lang);
   assert.ok(await hid.locator('canvas').evaluateAll(els=>els.every(el=>{
     const frame=el.closest('.gb-body').getBoundingClientRect();
     const r=el.getBoundingClientRect();
     return r.width>=100 && r.left>=frame.left-1 && r.right<=frame.right+1;
   })));
   if(process.env.GC_PROOF)await dialog.screenshot({path:process.env.GC_PROOF+'-reader-'+lang+'.png'});
   await hid.locator('summary').click();
   await q('[data-trial]').waitFor();
 }
 assert.equal(called.length,beforeTrial);
 assert.equal(await q('video').count(),0);
 console.log('✓ USB and Bluetooth test codes decode, Enter/Tab and Arabic keyboard bursts work in three languages, no receipt or lookup');
 const total=called.filter(x=>x.startsWith('stock')).length;
 await p.evaluate(()=>{
   const sensor=document.createElement('canvas'),ctx=sensor.getContext('2d');
   sensor.width=1024;sensor.height=768;
   const media={getUserMedia:async()=>{
     const stream=sensor.captureStream(15);window.trialTrack=stream.getVideoTracks()[0];
     let n=0;const timer=setInterval(()=>{
       if(window.trialTrack.readyState==='ended'){clearInterval(timer);return}
       ctx.fillStyle=++n%2?'#eee':'#edf';ctx.fillRect(0,0,2,2);
     },80);
     return stream;
   }};
   Object.defineProperty(navigator,'mediaDevices',{value:media,configurable:true});
   const bar=document.createElement('canvas');
   JsBarcode(bar,'49000000000001',{height:140,width:4,format:'CODE128'});
   ctx.fillStyle='white';ctx.fillRect(0,0,1024,768);ctx.fillStyle='black';
   ctx.font='bold 44px Arial';ctx.fillText('GC-240 SAMPLE',160,270);ctx.drawImage(bar,170,385);
 });
 await fill('gc','GC-340');
 await q('[data-trial] button[type=submit]').click();
 await q('.gc-lr-live video').waitFor();
 await p.waitForFunction(()=>document.querySelector('.gc-lr-live-count')?.textContent.includes('1 / 100'),null,{timeout:18000});
 await q('.gc-lr-done').click();await q('.gb-table').waitFor();
 assert.match(await dialog.innerText(),/49000000000001/);
 assert.equal(await p.evaluate(()=>window.trialTrack.readyState),'ended');
 assert.equal(called.filter(x=>x.startsWith('stock')).length,total);
 assert.equal(writes.length,7);
 await fit('trial');assert.deepEqual(errors,[]);
 await context.close();
 const other=await staffPage(browser,{tab:'overview',overrides:{'fn:staff-auth-verify':{authorized:true,staff:{...staffProfile(),role:'finance'}}}});
 assert.equal(await other.page.evaluate(()=>{window.GCTools.open('inventory');return !!document.querySelector('dialog.gc-task')}),false);
 await other.context.close();
 console.log('✓ Branch inventory, moves, private photo conversion, discrepancies, duplicate, locking, language changes, no-write camera and stream cleanup');
}finally{await browser.close()}
