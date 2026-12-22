// Run both Edge handlers with the local Supabase stub. All directory entries,
// links and contacts are synthetic. Browser traffic is limited to site assets.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import ts from 'typescript';
import {fixtures} from './support/supabase-client-stub.mjs';
import {linkAssurance} from './support/assurance.mjs';
import {launchStaffBrowser, setSiteLanguage, staffPage} from './harness/staff-page.mjs';

const env = {SUPABASE_URL:'https://example.invalid', SUPABASE_ANON_KEY:'anon-key', SUPABASE_SERVICE_ROLE_KEY:'service-key'};
let handle;
globalThis.Deno = {env:{get:key=>env[key]}, serve:handler=>{handle=handler}};
const edge = async name => {
  const source = readFileSync(new URL('../supabase/functions/'+name+'/index.ts',import.meta.url),'utf8');
  const {outputText} = ts.transpileModule(source,{compilerOptions:{target:'ES2022',module:'ES2022'}});
  const stub = new URL('./support/supabase-client-stub.mjs',import.meta.url);
  const js = linkAssurance(outputText).replace('npm:@supabase/supabase-js@2',stub.href);
  assert(!js.includes('npm:'));
  handle = null;
  await import('data:text/javascript;base64,'+Buffer.from(js+'\n//# sourceURL='+name+'-fixture.mjs').toString('base64'));
  assert(handle);
  return handle;
};
const admin = await edge('account-admin'), activation = await edge('customer-activate');
const request = async (fn, body, actor='super_admin')=>{
  globalThis.__token=actor;
  const res=await fn(new Request('https://example.invalid/functions/v1/'+(fn===admin?'account-admin':'customer-activate'),{
    method:'POST',headers:{origin:'https://globallcloud.com',authorization:'Bearer '+actor,'content-type':'application/json'},
    body:JSON.stringify(body)
  }));
  return {status:res.status, body:await res.json()};
};
const staff = (action,data={},actor)=>request(admin,{kind:'customer',action,data},actor);
const id = i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
const customer = (i,extra={})=>({
  id:id(i),code:'GC-'+i,gc_code:'GC-'+i,normalized_gc_code:'GC-'+i,name:'Customer '+i,
  phone:'+12025550'+i,whatsapp_phone:null,auth_user_id:null,is_active:true,...extra
});
function setup(){
  fixtures.staff=['super_admin','admin'].map(role=>({id:role,role,branch:'all',is_active:true,full_name:'Test'}));
  fixtures.customer_directory=[
    ...Array.from({length:31},(_,i)=>customer(100+i)),
    customer(201,{phone:'0750 000 0001'}),
    customer(202,{phone:null,whatsapp_phone:'٠٠٩٦٤٧٥٠٠٠٠٠٠٠١'}),
    customer(203,{phone:'+12025550131',whatsapp_phone:'+12025550131'}),
    customer(204,{phone:null}),customer(205,{is_active:false}),
    customer(206,{auth_user_id:'auth-existing'}),customer(207,{auth_user_id:'auth-complete'}),
    customer(208,{phone:'+12025550132',whatsapp_phone:'+12025550133'}),
    customer(209,{phone:'+12025550132'}),
  ];
  fixtures.customer_activation_links=[{
    id:'used',directory_customer_id:id(207),created_at:'2026-01-01T12:00:00Z',used_at:'2026-01-01T12:05:00Z',expires_at:'2026-01-08T12:00:00Z'
  }];
  fixtures.__authUsers={};
  fixtures.__authCreated=0;
  fixtures.__writes=[];
  fixtures.__authAdmin=[];
  fixtures.__rpcResults={consume_public_message_rate_limit:true};
}
const review=c=>({id:c.id,gc_code:c.gc_code,phone:c.phone,has_account:c.has_account,last_link_at:c.invite?.last_sent_at??null});
setup();
assert.equal((await staff('invites',{},'admin')).status,403);
const snapshot=(await staff('invites')).body.customers;
const preview=i=>review(snapshot.find(c=>c.id===id(i)));
const claim=(ids,approval=false)=>({ids:ids.map(id),review:ids.map(preview),confirm_shared:approval});
assert.deepEqual(snapshot.filter(c=>c.shared_phone).map(c=>c.gc_code).sort(),['GC-201','GC-202','GC-209']);
assert.equal((await staff('invite',{ids:[id(201)]})).body.results[0].reason,'shared_phone');
assert((await staff('invite',claim([201,202],true))).body.results.every(r=>r.reason==='shared_phone'));
assert.equal((await staff('invite',claim([207]))).body.results[0].reason,'already_activated');
assert.equal((await staff('invite',{ids:[id(201)],review:[preview(202)],confirm_shared:true})).status,400);
const dir = i=>fixtures.customer_directory.find(c=>c.id===id(i));
dir(201).phone='+12025550190';
dir(101).gc_code='GC-900';
dir(102).auth_user_id='new-account';
dir(104).whatsapp_phone=dir(105).phone;
fixtures.customer_activation_links.push({directory_customer_id:id(103),created_at:new Date().toISOString(),expires_at:'2099-01-01T00:00:00Z'});
assert((await staff('invite',claim([201,101,102,103],true))).body.results.every(r=>r.reason==='recipient_changed'));
assert.equal((await staff('invite',claim([105]))).body.results[0].reason,'shared_phone');
assert.equal(fixtures.__writes.length,0);
assert.equal(fixtures.__authAdmin.length,0);
console.log('Shared, activated and changed destinations excluded before binding, revocation or issuance');
setup();
assert.equal((await staff('invite',claim([201],true))).body.results[0].status,'invited');
setup();
for(let n=1000;n<=2000;n++)fixtures.customer_directory.push(customer(n,{phone:null}));
dir(116).gc_code=dir(116).code='GC-0116';
dir(2000).phone=dir(100).phone;
const paged=(await staff('invites')).body.customers;
assert(paged.find(c=>c.id===id(100)).shared_phone);
assert.equal(paged.find(c=>c.id===id(116)).gc_code,'GC-0116');
assert.equal((await staff('invite',claim([100]))).body.results[0].reason,'shared_phone');
assert.equal(fixtures.__writes.length,0);
setup();
const browser = await launchStaffBrowser();
const issued=[], batches=[], unexpected=[];
let mode='ok';
async function prepare(page) {
  await page.route('**/functions/v1/account-admin',async route=>{
    const req=route.request();
    if(req.method()!=='POST')return route.fallback();
    const arg=req.postDataJSON();
    if(arg?.kind!=='customer'||!['invite','invites'].includes(arg.action))return route.fallback();
    if(arg.action==='invite'){
      batches.push(arg.data);
      if(mode==='offline')return route.abort();
      if(mode==='wrong')return route.fulfill({
        headers:{'access-control-allow-origin':new URL(page.url()).origin},
        json:{ok:true,results:[{...issued[0],id:arg.data.ids[0]}]}
      });
    }
    const result=await request(admin,arg);
    if(arg.action==='invite'){
      for(const r of result.body.results||[]){
        if(r.status!=='invited')continue;
        issued.push(r);
      }
    }
    return route.fulfill({status:result.status,headers:{'access-control-allow-origin':new URL(page.url()).origin},json:result.body});
  });
  await page.route('https://wa.me/**',r=>{unexpected.push('outbound');return r.abort()});
  await page.addInitScript(()=>{
    window.handoffs=[];
    window.copiedCount=0;
    const click=HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click=function(){
      const u=new URL(this.href,location.href);
      if (u.hostname!=='wa.me')return click.apply(this,arguments);
      const msg=u.searchParams.get('text')||'';
      window.handoffs.push({
        expected:u.pathname==='/12025550100'&&msg.includes('GC-100')&&msg.includes('https://globallcloud.com/#activate='),
        protected:this.rel.includes('noopener')&&this.rel.includes('noreferrer'),
      });
    };
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{window.copiedCount++;}}});
  });
}
try {
  const {page:p,errors}=await staffPage(browser,{tab:'customers',width:390,beforeNavigate:prepare});
  p.setDefaultTimeout(11000);
  const q=s=>p.locator('#gcoModal '+s), get=id=>q('[data-gco-'+id+']');
  const entry=p.locator('[data-gco-open=invites]').first();
  const shot=async name=>{
    if(process.env.GC_WORK_SHOTS) await p.screenshot({path:process.env.GC_WORK_SHOTS+'/'+name+'.png'});
  };
  const open=async()=>{await entry.click();await get('categories').waitFor()};
  const filter=async value=>get('categories').selectOption(value);
  const confirm=async (yes=true)=>{
    const answer=p.waitForEvent('dialog').then(async d=>{assert.equal(d.type(),'confirm');if(yes)await d.accept();else await d.dismiss()});
    await Promise.all([answer,get('create').click()]);
  };
  const fit=async desc=>{
    const spill=await p.locator('#gcoModal').evaluate(el=>[el,...el.querySelectorAll('.gco-modal,.gco-body,.gco-invites,.gco-row,.gco-review,.gco-acts,.gco-who,.gco-phone,.gco-state,.btn,.gco-chip')]
      .filter(e=>e.clientWidth && e.scrollWidth > e.clientWidth+3).map(e=>[e.className,e.scrollWidth,e.clientWidth]));
    assert.deepEqual(spill,[],desc);
  };
  await setSiteLanguage(p,'en');
  await open();
  assert.equal(await get('pick').count(),25);
  assert.equal(await q('[data-gco-filter=shared] b').innerText(),'3');
  await shot('invites');
  await p.setViewportSize({width:1000,height:820});
  await q('[data-gco-filter=shared]').click();
  assert.equal(await get('pick').count(),3);
  await q('[data-gco-filter=ready]').click();
  await fit('desktop');
  await p.setViewportSize({width:390,height:820});
  await get('select').click();
  assert.equal(await q('[data-gco-pick]:checked').count(),25);
  await q('[data-gco-page="1"]').click();
  assert.equal(await q('[data-gco-pick]:checked').count(),0);
  await get('create').click();
  assert.equal(await get('pick').count(),25);
  assert.equal(await get('pages').isVisible(),false);
  await confirm(false);
  assert.equal(batches.length,0);
  await get('clear').click();
  await get('clear').click();
  await filter('all');
  await get('q').fill('GC-201');
  assert.equal(await get('select').isVisible(),false);
  await get('q').fill('GC-10');
  assert.equal(await get('pick').count(),0);
  await get('q').fill('');
  await filter('shared');
  await get('pick').first().check();
  await get('pick').nth(1).click();
  assert.equal(await q('[data-gco-pick]:checked').count(),1);
  await get('create').click();
  await confirm(false);
  await get('clear').click();
  await get('clear').click();
  assert.equal(batches.length,0);
  await filter('ready');
  const choose=async number=>q('[data-gco-pick="'+id(number)+'"]').check();
  for(const i of [100,101,102,103])await choose(i);
  await get('q').fill('GC-١٠٤');
  await choose(104);
  await get('create').click();
  assert.equal(await get('pick').count(),5);
  for(const [lang,width,theme] of [['ckb',320,'dark'],['ar',375,'light'],['en',1366,'light'],['en',390,'dark']]){
    await p.setViewportSize({width,height:824});
    await setSiteLanguage(p,lang);
    await p.evaluate(t=>{if(document.documentElement.dataset.gcTheme!==t)document.querySelector('button[data-staff-theme]').click()},theme);
    await get('create').filter({hasText:'5'}).waitFor();
    assert.equal(await q('[data-gco-pick]:checked').count(),5);
    await shot('review-'+width);
    await fit(lang+width);
  }
  assert.equal(fixtures.__writes.length,0);
  await confirm();
  await get('next').waitFor();
  assert.equal(batches.length,1);
  assert.deepEqual(batches[0].ids,[100,101,102,103,104].map(id));
  assert.equal(batches[0].review.length,5);
  assert.equal(batches[0].confirm_shared,false);
  assert.equal(issued.length,5);
  assert.equal(await get('sent').count(),5);
  assert.equal(await get('q').inputValue(),'');
  assert.equal(await q('a[href*="wa.me"]').count(),0);
  assert.deepEqual(await p.evaluate(()=>window.handoffs),[]);
  for(const [lang,width] of [['ar',320],['ckb',375],['en',390]]){
    await p.setViewportSize({width,height:812});
    await setSiteLanguage(p,lang);
    const message=await p.evaluate(()=>{
      const text=window.gcCustomerOnboarding._test.inviteMessage({
        gc_code:'GC-999',name:'Customer',link:'https://example.invalid',expires_at:'2099-04-12T08:00:00Z'
      });
      return {english:/^Hello /.test(text),arabic:/^مرحب/.test(text),kurdish:/^سڵاو /.test(text),
        mixedEnglish:/[\u0600-\u06ff]/.test(text),mixedArabic:/[ڕڵێۆە]/.test(text)};
    });
    assert(message[{ckb:'kurdish',ar:'arabic',en:'english'}[lang]],lang+' greeting');
    if(lang==='en')assert(!message.mixedEnglish,'Untranslated WhatsApp text');
    if(lang==='ar')assert(!message.mixedArabic,'Untranslated WhatsApp text');
    await shot('handoff-'+lang);
    await fit('handoff '+lang);
  }
  await get('next').click();
  await get('wa').first().click();
  await get('copy').first().click();
  assert.equal(await p.evaluate(()=>window.copiedCount),1);
  const clicks=await p.evaluate(()=>window.handoffs);
  assert.equal(clicks.length,2);
  assert(clicks.every(c=>c.expected&&c.protected));
  const sent=()=>q('[data-gco-sent][aria-pressed=true]').count();
  assert.equal(await sent(),0);
  await get('sent').first().click();
  assert.equal(await sent(),1);
  assert.match(await get('next').innerText(),/GC-101/);
  await get('sent').first().click();
  assert.equal(await sent(),0);
  assert.match(await get('next').innerText(),/GC-100/);
  await get('q').fill('gc ۱۰۳');
  assert.equal(await get('sent').count(),1);
  assert.match(await get('next').innerText(),/GC-103/);
  await get('q').fill('nobody');
  assert.equal(await get('next').count(),0);
  await get('q').fill('');
  assert.equal(await p.evaluate(()=>[location.href,document.body.innerHTML,JSON.stringify(localStorage),JSON.stringify(sessionStorage)].some(v=>v.includes('#activate='))),false);
  assert.equal(batches.length,1);
  console.log('Five reviewed customers across searches. Ready-only page selection, shared review, cancellation, manual sent counts, undo and languages passed');
  const writes=fixtures.__writes.length;
  for(const [i,scenario] of [[106,'changed'],[107,'wrong'],[108,'offline']]){
    mode=scenario;
    await filter('ready');
    assert(!await get('sendbar').isVisible());
    await choose(i);
    await get('create').click();
    if(scenario==='changed')dir(i).phone='+12025550192';
    await confirm();
    await get('errors').filter({hasText:'GC-'+i}).waitFor();
    assert.equal(await get('sent').count(),5);
    assert.equal(fixtures.__writes.length,writes);
    assert.equal(await q('[data-gco-wa="'+id(i)+'"]').count(),0);
    assert.equal(batches.filter(b=>b.ids.includes(id(i))).length,1);
  }
  await filter('check');
  assert.equal(await get('pick').count(),0);
  assert.equal(await q('.gco-row').count(),3);
  await filter('session');
  assert.equal((await p.evaluate(()=>window.handoffs)).length,2);
  console.log('Changed phone, wrong account response and connection loss never present a link or retry a write');
  // Display only confirmed links for the right recipient; no resend on loss.
  const close=p.locator('#gcoModal [data-gco-close]');
  const cancelClose=p.waitForEvent('dialog').then(d=>d.dismiss());
  await Promise.all([cancelClose,close.click()]);
  assert.equal(await get('sent').count(),5);
  await p.evaluate(()=>{window.gcStaffIdentity=null;window.dispatchEvent(new Event('gc:staff-verified'))});
  await p.locator('#gcoModal').waitFor({state:'detached'});
  assert.deepEqual(errors,[]);
  assert.deepEqual(unexpected,[]);
} finally {await browser.close()}

// The existing in-memory stub records writes instead of persisting them.
// Apply its bind/insert and claim responses only to the local fixture.
const inserted=fixtures.__writes.filter(w=>w.table==='customer_activation_links'&&w.op==='insert');
assert.equal(inserted.length,5);
for(const [n,write] of inserted.entries()){
  const row=write.v, c=fixtures.customer_directory.find(x=>x.id===row.directory_customer_id);
  assert.equal(c.id,id(100+n));
  const bound=fixtures.__writes.find(w=>w.table==='customer_directory'&&w.op==='update'&&w.v.auth_user_id===row.auth_user_id);
  assert(bound);
  c.auth_user_id=bound.v.auth_user_id;
  fixtures.customer_activation_links.push({id:id(700+n),...row,used_at:null,revoked_at:null});
}
assert.equal(new Set(inserted.map(w=>w.v.auth_user_id)).size,5);
assert.equal(new Set(inserted.map(w=>w.v.token_hash)).size,5);
for(const [n,reply] of issued.entries()){
  const token=new URL(reply.link).hash.slice('#activate='.length);
  assert(!JSON.stringify(fixtures.__writes).includes(token));
  const peek=await request(activation,{action:'peek',token},'');
  assert.equal(peek.status,200);
  assert.equal(peek.body.gc_code,'GC-'+(100+n));
  const old=fixtures.__writes.length;
  const result=await request(activation,{action:'set',token,password:randomUUID()+'a9Z'},'');
  assert.equal(result.status,200);
  assert.equal(result.body.gc_code,peek.body.gc_code);
  const claim=fixtures.__writes.slice(old).find(w=>w.table==='customer_activation_links'&&w.op==='update'&&w.v.used_at);
  assert(claim);
  const link=fixtures.customer_activation_links.find(l=>l.directory_customer_id===id(100+n));
  Object.assign(link,claim.v);
  const replay=await request(activation,{action:'peek',token},'');
  assert.equal(replay.body.code,'link_used');
  const repeat=await request(activation,{action:'set',token,password:randomUUID()+'a9Z'},'');
  assert.equal(repeat.body.code,'link_used');
}
assert.equal((await staff('invites')).body.customers.filter(c=>c.invite?.activated_at).length,6);
console.log('Five synthetic accounts and five distinct single-use links. Correct identity through activation, used links rejected');
