// No network subscription is created. All permissions, providers and users
// are isolated fixtures. The real registration-only test uses loopback only.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {launchStaffBrowser} from './harness/staff-page.mjs';
import {customerPayload,installMocks,seedSession} from './harness/mock-supabase.mjs';
const browser=await launchStaffBrowser(),baseURL=new URL(process.env.GC_SITE_URL||'http://127.0.0.1:8798').origin;
const serviceCode=readFileSync('app/alerts/worker.js','utf8');
for(const lang of ['ar','en','ckb','invalid']){
 const listeners={},messages=[],windows=[];
 const self={addEventListener:(name,fn)=>listeners[name]=fn,location:new URL(baseURL+'/app/alerts/worker.js?lang='+lang),
  registration:{showNotification:async(title,data)=>messages.push([title,data])},clients:{openWindow:async u=>windows.push(u)}};
 runInNewContext(serviceCode,{self,URL});
 let wait,closed=false;
 listeners.push({waitUntil:p=>wait=p,get data(){throw Error('Payload should not be read')}});
 await wait;assert.equal(messages.length,1);assert.equal(messages[0][1].lang,lang==='invalid'?'ckb':lang);
 listeners.notificationclick({waitUntil:p=>wait=p,notification:{close(){closed=true}}});
 await wait;assert.equal(closed,true);assert.deepEqual(windows,[baseURL+'/#notifications']);
 assert.deepEqual(Object.keys(listeners),['push','notificationclick']);
}
const flags={ready:true,channel:true,publicKey:'B'+'b'.repeat(86),devices:[]};
const calls=[],writes=[];
const service=(url,r)=>{
 if(r.method()==='GET')return {ok:true,count:0};
 const {action,data}=r.postDataJSON();
 if(action==='push_status'||action==='push_consent'){
   calls.push(data);
   if(action==='push_consent'){
     writes.push(data);
     if(data.enable)flags.devices=[{id:data.key,language:data.language,local:true,since:'2026-12-18T15:10:00Z',expires:'2027-03-18T15:10:00Z'}];
     else flags.devices=flags.devices.filter(x=>x.id!==data.key);
   }
   return {ok:true,settings:flags};
 }
 return {ok:true,settings:{},ready:false,rows:[],more:false};
};
try{
 if(process.env.GC_LOCAL_WORKER==='1'){
   assert.equal(new URL(baseURL).hostname,'127.0.0.1');
   const real=await browser.newContext({baseURL,serviceWorkers:'allow'});
   const page=await real.newPage();
   await page.goto('/robots.txt');
   const result=await page.evaluate(async()=>{
     const reg=await navigator.serviceWorker.register('/app/alerts/worker.js?lang=en',{scope:'/app/alerts/',updateViaCache:'none'});
     if(!reg.active)await new Promise((resolve,reject)=>{
       const timer=setTimeout(reject,6000);
       reg.installing.addEventListener('statechange',ev=>{if(ev.target.state==='activated'){clearTimeout(timer);resolve()}});
     });
     const scope=reg.scope,uncontrolled=!navigator.serviceWorker.controller,removed=await reg.unregister();
     return {scope,uncontrolled,removed};
   });
   assert.deepEqual(result,{scope:baseURL+'/app/alerts/',uncontrolled:true,removed:true});
   await real.close();console.log('✓ Isolated browser registered only the notification scope and received no page control');
 }
 const context=await browser.newContext({baseURL,viewport:{width:390,height:840},hasTouch:true,isMobile:true,reducedMotion:'reduce',serviceWorkers:'block'});
 await context.route('**/*',r=>r.request().method()==='GET'&&new URL(r.request().url()).origin===baseURL?r.continue():r.abort());
 await context.routeWebSocket('**/*',()=>{});
 await seedSession(context,'customer');
 const p=await context.newPage(),errors=[];
 p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(11000);
 await p.addInitScript(()=>{
   const log=window.gcPushLog=[];
   let sub,reg;
   Object.defineProperty(window,'Notification',{configurable:true,value:{permission:'default',requestPermission:async()=>{log.push('requested');return 'granted'}}});
   Object.defineProperty(window,'PushManager',{configurable:true,value:function(){}});
   Object.defineProperty(navigator,'serviceWorker',{configurable:true,value:{
     getRegistration:async()=>reg,
     register:async(url,opts)=>{
       log.push([url,opts]);
       return reg={scope:location.origin+opts.scope,active:{state:'activated'},pushManager:{
         getSubscription:async()=>sub,
         subscribe:async options=>{
           log.push([options.userVisibleOnly,options.applicationServerKey.length]);
           return sub={endpoint:'https://web.push.apple.com/'+'b'.repeat(80),unsubscribe:async()=>{log.push('removed');sub=null;return true}};
         }
       }};
     }
   }});
 });
 await installMocks(p,{role:'customer',overrides:{'fn:customer-self':customerPayload(),'fn:business-controls':service}});
 await p.goto('/#settings');
 const root=p.locator('#deviceAlerts'),q=s=>root.locator(s);
 await q('[name="agree"]').waitFor();
 const fit=async()=>assert.deepEqual(await p.locator('#deviceAlerts,#deviceAlerts *').evaluateAll(els=>els.filter(x=>x.clientWidth&&x.scrollWidth>x.clientWidth+2).map(x=>[x.tagName,x.className])),[]);
 const log=()=>p.evaluate(()=>window.gcPushLog);
 assert.equal(writes.length,0);assert.deepEqual(await log(),[]);
 await q('[type=submit]').click();assert.equal(writes.length,0);assert.deepEqual(await log(),[]);
 await q('[name=agree]').check();
 for(const [lang,width] of [['ckb',390],['ar',320],['en',480]]){
   await p.setViewportSize({width,height:840});await p.evaluate(x=>window.GCLocale.set(x),lang);await fit();
   assert.equal(await q('[name=agree]').isChecked(),true);
 }
 await q('[type=submit]').click();await q('[data-revoke]').waitFor();
 assert.equal(writes.length,1);assert.equal(writes[0].consent,'device-v1');assert.equal(writes[0].language,'en');
 assert.deepEqual(await log(),['requested',['/app/alerts/worker.js?lang=en',{scope:'/app/alerts/',updateViaCache:'none'}],[true,65]]);
 assert.doesNotMatch(await root.innerText(),/push\.apple/);await fit();
 await q('[data-revoke]').click();await q('[name=agree]').waitFor();
 assert.equal(writes[1].enable,false);assert.equal(writes[0].key,writes[1].key);assert.equal((await log()).at(-1),'removed');
 flags.channel=false;await q('[data-refresh-alerts]').click();await q('[data-push-reason]').waitFor();
 assert.equal(await q('[type=submit]').count(),0);
 flags.channel=true;flags.ready=false;await q('[data-refresh-alerts]').click();await root.getByText(/currently unavailable/).waitFor();
 assert.deepEqual(errors,[]);await context.close();
 console.log('✓ No implicit browser enrollment, opt-in across languages, scoped registration, generic text, revoke, quiet channel and worker outage');
}finally{await browser.close()}
