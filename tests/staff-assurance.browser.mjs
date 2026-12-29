import {launchStaffBrowser,setSiteLanguage,staffPage} from './harness/staff-page.mjs';
import {staffProfile} from './harness/mock-supabase.mjs';
import assert from 'node:assert/strict';
const browser=await launchStaffBrowser();
const now=new Date().toISOString(),old=new Date(Date.now()-6*3600000).toISOString();
const profile=role=>({authorized:true,staff:{...staffProfile(),role}});
let requests=0,block=false;
const snapshot={ok:true,staff:[{role:'super_admin',name:'A <img src=x>',branch:'all',protected:false,self:true,last_login:now,grants:0,permissions:8},
 {role:'warehouse_china',name:'B',branch:'china',protected:true,self:false,last_login:null,grants:1,permissions:5}],
 domain:{last:{at:old,id:102,state:'passed'}},backup:{last:{at:old,id:101,state:'failed'}},checked_at:now,
 failed_notifications:0,stalled_notifications:0,stalled_payments:0,inactive_grants:0,worker:now};
const overrides=role=>({
 'fn:staff-auth-verify':profile(role),
 'fn:business-controls':(url,r)=>{
   if (r.method()==='GET')return {ok:true,count:0};
   if(r.postDataJSON().action==='assurance'){requests++;return block?{ok:false}:snapshot}
   return {ok:true};
 },
 'fn:finance-control/':{kind:'backup_status',enabled:true,state:'verified',backup:'success',restore:'success',report:'success',run_id:103,started_at:now,restored_copy:{run_id:103,backed_up_at:now,age_seconds:7380,restore_seconds:87}}
});
try{
 const {page:p,context,errors}=await staffPage(browser,{tab:'overview',overrides:overrides('super_admin')});
 await p.locator('[data-ws-space=tools]').click();
 const open=p.locator('[data-tool=assurance]');
 await open.waitFor({timeout:15000});
 await open.click();
 const panel=p.locator('[data-work=assurance]');
 const data=panel.locator('[data-mfa-own]');
 await data.waitFor({timeout:10000});
 assert.equal(await panel.locator('img').count(),0);
 for(const [lang,w,labels] of [['ckb',320,['دواکەوتووە','سەرکەوتوو نەبوو','گەڕاندنەوە پشتڕاست کرایەوە']],
  ['ar',390,['متأخر','فشل','تم التحقق من الاستعادة']],['en',1280,['Overdue','Failed','Restore verified']]]){
   await p.setViewportSize({width:w,height:800});
   await setSiteLanguage(p,lang);
   const body=await panel.innerText();
   for(const l of labels)assert.ok(body.includes(l),body);
   assert.equal(await panel.getAttribute('dir'),lang==='en'?'ltr':'rtl');
   assert.deepEqual(await panel.locator('.gb-body,.gb-cell,.gb-grid,.gb-tools,button').evaluateAll(rows=>rows.filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className)),[]);
   assert.equal(await panel.locator('a[rel="noopener noreferrer"]').count(),3);
   if(process.env.GC_PROOF)await panel.screenshot({path:process.env.GC_PROOF+'-assurance-'+lang+'.png'});
 }
 assert.equal(requests,1);
 assert.match(await panel.innerText(),/2 hr · 3 min/);
 assert.match(await panel.innerText(),/1 min 27 sec/);
 assert.match(await panel.innerText(),/Admins without 2FA/);
 assert.match(await panel.innerText(),/Super admin/);
 const instructions=panel.locator('[data-mfa-guide]');
 const manual=panel.locator('[data-mfa-text]');
 assert.equal(await instructions.count(),0,'My own setup has its own action');
 // An owner can copy a generic message. No identity, current sign-in URL
 // or account-specific links are needed, including on clipboard denial.
 snapshot.staff[0].protected=true;
 const other={role:'admin',name:'NotForClipboard',branch:'all',protected:false,self:false,last_login:now,grants:0,permissions:6};
 snapshot.staff.push(other);
 await panel.locator('[data-work-refresh]').click();
 await instructions.waitFor();
 assert.equal(await data.count(),0);
 await p.evaluate(()=>{
   window.copies=[];
   Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
     async writeText(text){if(window.denyCopy)throw Error('Denied');window.copies.push(text)}
   }});
 });
 for(const [lang,phrase] of [['en','Never share'],['ar','لا تشارك'],['ckb','بۆ کەس مەنێرە']]){
   await p.setViewportSize({width:320,height:800});
   await setSiteLanguage(p,lang);
   const calls=requests;
   await instructions.click();
   await panel.locator('[data-mfa-result]').filter({hasText:/\S/}).waitFor();
   const message=await p.evaluate(()=>window.copies.at(-1));
   assert.ok(message.includes(phrase)&&message.includes('QR'));
   assert.deepEqual(message.match(/https?:\/\/\S+/g),['https://globallcloud.com/staff?tab=settings#manageMfa']);
   assert.doesNotMatch(message,/NotForClipboard|img src|@|token|super_admin|[0-9]{6}/i);
   assert.equal(requests,calls);
   assert.equal(await manual.isVisible(),false);
   assert.ok(await instructions.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 }
 await p.evaluate(()=>{window.denyCopy=true});
 await instructions.click();await manual.waitFor();
 assert.equal(await manual.inputValue(),await p.evaluate(()=>window.copies.at(-1)));
 assert.ok(await manual.evaluate(el=>el.readOnly&&el.selectionStart===0&&el.selectionEnd===el.value.length));
 assert.equal(await p.locator('#staffSecurity').count(),0);
 if(process.env.GC_PROOF)await instructions.evaluate(el=>el.scrollIntoView({block:'center'})).then(()=>p.screenshot({path:process.env.GC_PROOF+'-mfa-help.png'}));
 other.protected=true;
 snapshot.staff[0].protected=false;
 await panel.locator('[data-work-refresh]').click();await data.waitFor();
 assert.equal(await instructions.count(),0);
 await setSiteLanguage(p,'en');
 await p.setViewportSize({width:1280,height:800});
 // A verified manual backup cannot fill a missed daily slot. Erbil is UTC+3.
 const run=at=>({last:{at:'2026-12-'+at+'Z',id:101,state:'passed'}});
 const prev=run('18T00:25:00');
 for(const [checked,backup,label] of [
   ['19T00:22:00',prev,'Passed'],['19T00:23:00',prev,'Awaiting scheduled run'],
   ['19T02:22:59',prev,'Awaiting scheduled run'],['19T02:23:00',prev,'Overdue'],
   ['19T02:35:00',run('19T00:26:00'),'Passed'],['19T06:00:00',run('19T05:23:44'),'Passed after delay'],
   ['19T07:00:00',{last:{...run('19T05:23:00').last,state:'running'}},'In progress'],
   ['19T07:30:00',{last:{...run('19T05:23:00').last,state:'running'}},'Overdue'],
   ['19T02:30:00',null,'Unknown'],['19T03:00:00',{},'Overdue'],['19T03:00:00',run('19T16:00:00'),'Unknown']
 ]){
    snapshot.checked_at='2026-12-'+checked+'Z';snapshot.backup=backup;
    await panel.locator('[data-work-refresh]').click();
    const cell=panel.locator('article').filter({hasText:'Last scheduled backup'}).locator('strong');
    await cell.getByText(label,{exact:true}).waitFor({timeout:5000});
    assert.ok((await panel.innerText()).includes('Restore verified'));
 }

 const notices=await p.evaluate(()=>Array.from({length:5},()=>window.gcRejectedSignIn()));
 assert.equal(notices[3],'');assert.match(notices[4],/sign-in failures/);
 assert.ok(await p.evaluate(()=>JSON.parse(localStorage.getItem('gc-staff-rejected-v1')).every(x=>typeof x==='number')));
 block=true;await panel.locator('[data-work-refresh]').click();
 await panel.getByText(/Unable to verify/).waitFor({timeout:8000});
 block=false;await panel.locator('[data-work-refresh]').click();
 await data.waitFor();
 await data.click();await p.locator('#manageMfa').waitFor({timeout:9000});
 await p.waitForFunction(()=>!!document.querySelector('dialog[open],#gcModal'));
 assert.equal(await panel.count(),0);
 assert.deepEqual(errors,[]);
 await context.close();
 const before=requests;
 for(const r of ['warehouse','accountant','admin']){
   const next=await staffPage(browser,{tab:'overview',overrides:overrides(r)});
   await next.page.locator('.tower-hero').waitFor();
   assert.equal(await next.page.locator('[data-tool=assurance]').count(),0);
   await next.page.evaluate(()=>window.GCTools.open('assurance'));
   assert.equal(await next.page.locator('[data-work=assurance]').count(),0);
   await next.context.close()
 }
 assert.equal(before,requests);
 console.log('✓ Owner-only monitoring, login warning, enrollment, all three languages, safe retries, scheduled failure separate from manual success');
}finally{await browser.close()}
