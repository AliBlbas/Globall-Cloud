// Run both Edge handlers with the local Supabase stub. All directory entries,
// links and contacts are synthetic. Browser traffic is limited to site assets.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import XLSX from '../vendor/xlsx-0.20.3.full.min.js';
import {edgeFunction, fixtures} from './harness/edge-function.mjs';
import {launchStaffBrowser, setSiteLanguage, staffPage} from './harness/staff-page.mjs';
import {wrongBadgesIn} from './harness/readable.mjs';

const admin = await edgeFunction('account-admin'), activation = await edgeFunction('customer-activate');
const request = (fn, body, actor) => fn(body, actor);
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
    id:'used',directory_customer_id:id(207),phone:'+12025550207',created_at:'2026-01-01T12:00:00Z',used_at:'2026-01-01T12:05:00Z',expires_at:'2026-01-08T12:00:00Z'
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
fixtures.customer_activation_links.push({directory_customer_id:id(103),phone:dir(103).phone,created_at:new Date().toISOString(),expires_at:'2099-01-01T00:00:00Z'});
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
    if(arg.action==='invites'&&mode==='read-error')return route.fulfill({json:{ok:false},status:503,
      headers:{'access-control-allow-origin':new URL(page.url()).origin}});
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
// Same in-memory handler as the invitations. The browser never forwards a file,
// a phone or an activation request to the production service.
const everyBadge=async(p,name)=>{
  const wanted=await p.evaluate(()=>document.documentElement.dataset.gcTheme);
  for(const theme of ['light','dark'].sort(t=>t===wanted?1:-1)){
    await p.evaluate(t=>{if(document.documentElement.dataset.gcTheme!==t)document.querySelector('button[data-staff-theme]').click()},theme);
    await p.waitForFunction(()=>!document.querySelector('#gcoModal').getAnimations({subtree:true}).some(a=>a.effect.getComputedTiming().endTime!==Infinity));
    assert.deepEqual(await p.evaluate(wrongBadgesIn,'#gcoModal'),[],name+' '+theme);
  }
};
async function checkPhoneReview() {
  setup();
  for(let i=1001;i<=1451;i++)fixtures.customer_directory.push(customer(i,{phone:null}));
  const queries=[];
  let hold, delayed, truncated=false;
  const intercept=async page=>{
    await prepare(page);
    await page.route('**/functions/v1/account-admin', async route=>{
      if(route.request().method()!=='POST')return route.fallback();
      const arg=route.request().postDataJSON();
      if(arg.action!=='import_phones')return route.fallback();
      queries.push(arg.data);
      const result=await request(admin,arg);
      const gate=hold;
      if(gate){ hold=null;delayed();await gate; }
      const json=truncated&&arg.data.apply?{...result.body,summary:{}}:result.body;
      return route.fulfill({status:result.status,headers:{'access-control-allow-origin':new URL(page.url()).origin},json});
    });
  };
  const {page:p,errors}=await staffPage(browser,{tab:'customers',width:390,beforeNavigate:intercept});
  p.setDefaultTimeout(11000);
  const q=s=>p.locator('#gcoModal '+s), get=x=>q('[data-gco-'+x+']');
  const preview=get('preview'), apply=get('apply'), paste=get('paste');
  const check=async()=>{await preview.click();await apply.waitFor()};
  const save=async yes=>{
    const reply=p.waitForEvent('dialog').then(d=>yes?d.accept():d.dismiss());
    await Promise.all([reply,apply.click()]);
  };
  const shot=async name=>{
    if(process.env.GC_WORK_SHOTS)await p.screenshot({path:process.env.GC_WORK_SHOTS+'/phones-'+name+'.png'});
  };
  const original='GC-204 +12025550174';
  const file=async rows=>get('file').setInputFiles({name:'contacts.csv',mimeType:'text/csv',buffer:Buffer.from('GC,Phone\n'+rows)});
  const blocked=()=>assert.equal(fixtures.__writes.length,0);
  await setSiteLanguage(p,'en');
  await p.locator('.customer-control-hero .ws-fold').click();
  await p.locator('[data-gco-open=phones]').first().click();
  await paste.waitFor();
  assert.equal(await get('result').evaluate(e=>e.offsetHeight),0,'no empty box before there is a result');
  assert.equal(await q('.gco-check').first().evaluate(e=>getComputedStyle(e).borderTopWidth),'0px','not the warning box of the payment form');
  await paste.fill('GC-204 +12025550160 / +12025550161\nGC-204,GC-201,+12025550162');
  await check();
  assert.equal(await apply.isDisabled(),true);
  assert.equal(await q('[data-gco-result] .gco-row').count(),2);
  assert(queries.at(-1).rows.every(r=>r.multiple_values && !r.phone));
  assert.match(await get('result').textContent(),/one code and one number/i);
  await paste.fill('GC-204   0750 123 4567\nGC-201, +971 50 123 4567\n202\t07701234567');
  await check();
  assert.deepEqual(queries.at(-1).rows.map(r=>r.gc_code),['GC-204','GC-201','202']);
  // New, kept and not found: each has its own colour in both themes.
  dir(201).phone='+12025550163';
  await paste.fill('GC-204 0750 123 4567\nGC-201 0750 765 4321\nGC-9999 0750 765 4322');
  await check();
  const kinds=await q('.gco-row .pill').evaluateAll(l=>l.map(e=>e.className.replace('pill','').trim()));
  assert.deepEqual(kinds.sort(),['mint','red','warn']);
  await everyBadge(p,'phone list');
  // A table pasted from Excel says which columns it was read from, with the first customer as the proof.
  const read=get('read'), says=async()=>(await read.innerText()).replace(/\s+/g,' ').trim();
  assert.ok(await read.isHidden(),'plain lines have no columns');
  await paste.fill('Name\tCode\tCity\tWhatsApp\nDemo\tGC-204\tErbil\t0750 123 4567\nTest\tGC-201\tDuhok\t0750 765 4321');
  assert.ok(await read.isVisible());
  assert.equal(await says(),'GC column 2: GC-204 · Phone column 4: 0750 123 4567');
  await check();
  assert.deepEqual(queries.at(-1).rows,[{line:2,gc_code:'GC-204',phone:'0750 123 4567'},{line:3,gc_code:'GC-201',phone:'0750 765 4321'}]);
  await setSiteLanguage(p,'ckb');
  assert.equal(await says(),'ستوونی GC 2: GC-204 · ستوونی مۆبایل 4: 0750 123 4567');
  await setSiteLanguage(p,'en');
  await paste.fill('0750 123 4567\tGC-204\n0750 765 4321\tGC-201');
  assert.equal(await says(),'GC column 2: GC-204 · Phone column 1: 0750 123 4567');
  await paste.fill('Name\tCode\tPhone\tMobile\nDemo\tGC-204\t0750 123 4567\t0750 765 4321');
  assert.ok(await read.isHidden(),'two phone columns: nothing is claimed');
  const csv=async text=>get('file').setInputFiles({name:'sheet.csv',mimeType:'text/csv',buffer:Buffer.from(text)});
  await csv('\ufeffGC,Name,Phone,Backup\r\n\r\nGC-204,"Demo, ""Quoted"" +12025550163",+12025550162,+12025550161');
  await q('[data-gco-example=phone]').filter({hasText:'+12025550162'}).waitFor();
  await check();
  assert.deepEqual(queries.at(-1).rows,[{line:3,gc_code:'GC-204',phone:'+12025550162'}]);
  await csv('GC;Name;Phone\nGC-204;"Demo;\nContact";+12025550163\nGC-201;Test;+12025550164');
  await q('[data-gco-example=phone]').filter({hasText:'+12025550163'}).waitFor();
  await check();
  assert.deepEqual(queries.at(-1).rows.map(r=>[r.line,r.phone]),[[2,'+12025550163'],[4,'+12025550164']]);
  for(const malformed of ['GC,Phone\nGC-204,"+12025550166','GC,Phone\nGC-204,+12025550166,+12025550167']) {
    await p.evaluate(()=>document.getElementById('gcToast')?.remove());
    await csv(malformed);
    await p.locator('#gcToast').filter({hasText:'columns on line 2'}).waitFor();
    assert.equal(await apply.count(),0);
  }
  await csv('GC,Phone,Mobile\nGC-204,+12025550166,+12025550167');
  await get('columns').waitFor();
  assert.equal(await q('[data-gco-col=phone]').inputValue(),'-1');
  await q('[data-gco-col=phone]').selectOption('2');
  await check();
  assert.equal(queries.at(-1).rows[0].phone,'+12025550167');
  await csv('GC-204,\nGC-201,+12025550168');
  await q('[data-gco-example=gc]').filter({hasText:'GC-204'}).waitFor();
  await p.waitForFunction(()=>!document.querySelector('[data-gco-header]').checked);
  await check();
  assert.deepEqual(queries.at(-1).rows.map(r=>r.line),[2],'a code without a number is no mistake and is not sent');
  blocked();
  await paste.fill(original);
  await check();
  await paste.fill('GC-204 +12025550175');
  assert.equal(await apply.count(),0);
  let release;
  const started=new Promise(resolve=>{delayed=resolve});
  hold=new Promise(resolve=>{release=resolve});
  await preview.click();
  await started;
  await paste.fill(original);
  release();
  await p.waitForFunction(()=>!document.querySelector('[data-gco-preview]').disabled);
  assert.equal(await apply.count(),0);
  await check();
  await file('GC-204,+12025550176');
  await get('columns').waitFor();
  assert.equal(await apply.count(),0);
  await check();
  await q('[data-gco-col=phone]').selectOption('0');
  assert.equal(await apply.count(),0);
  await q('[data-gco-col=phone]').selectOption('1');
  await check();
  await get('header').uncheck();
  assert.equal(await apply.count(),0);
  await get('header').check();
  await check();
  await get('overwrite').check();
  assert.equal(await apply.count(),0);
  blocked();

  const sheet=XLSX.utils.aoa_to_sheet([]);
  XLSX.utils.sheet_add_aoa(sheet,[['GC','Phone'],[],['GC-204','+12025550162'],[],['GC-201','07500000001']],{origin:'C3'});
  sheet['!ref']='C3:D7';
  const buffer=Buffer.from(XLSX.write({SheetNames:['Contacts'],Sheets:{Contacts:sheet}},{bookType:'xlsx',type:'array'}));
  await get('file').setInputFiles({name:'contacts.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer});
  await q('[data-gco-example=phone]').filter({hasText:'+12025550162'}).waitFor();
  assert.match(await q('[data-gco-col=phone] option:checked').textContent(),/4/);
  await check();
  assert.deepEqual(queries.at(-1).rows.map(r=>[r.line,r.phone]),[[5,'+12025550162'],[7,'07500000001']]);
  blocked();

  // The list that the owner fills in by hand: many numbers are still empty, the codes stay. The title row is Kurdish,
  // a phone writes the number with or without its zero, and the notes beside the table are not read.
  const toFill=XLSX.utils.aoa_to_sheet([['کۆدی GC','ژمارەی مۆبایل','ناو','کارتۆن','بار',null,'چۆن پڕی بکەمەوە؟'],['GC-204','0750 123 4567','',1,'1',null,'نموونە: 0750 123 4567'],
    ['GC-201','','Demo',0,'1, 2'],['GC-205','  ','',9,'28-12-2026'],['GC-206',7501234568,'',2,'2']]);
  await get('file').setInputFiles({name:'to-fill.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer:Buffer.from(XLSX.write({SheetNames:['ژمارەکان'],Sheets:{'ژمارەکان':toFill}},{bookType:'xlsx',type:'array'}))});
  await q('[data-gco-example=phone]').filter({hasText:'0750 123 4567'}).waitFor();
  const unfilled={ckb:'2 دێڕ ژمارەی تێدا نەنووسراوە و وەرناگیرێت.',ar:'عدد الصفوف بلا رقم: 2. لن تُقرأ.',en:'Rows without a number: 2. They are left out.'};
  for (const [lang,words] of Object.entries(unfilled)) {
    await setSiteLanguage(p,lang);
    await get('unfilled').filter({hasText:words}).waitFor();
  }
  await get('count').filter({hasText:'2'}).waitFor();
  await check();
  assert.deepEqual(queries.at(-1).rows.map(r=>[r.line,r.gc_code,r.phone]),[[2,'GC-204','0750 123 4567'],[5,'GC-206','7501234568']]);
  await file('GC-204,+12025550176');
  await get('columns').waitFor();
  assert.ok(await get('unfilled').isHidden(),'nothing is missing in this list');

  const large=Array.from({length:451},(_,i)=>'GC-'+(1001+i)+',+12025550160').join('\n');
  await file(large);
  await get('count').filter({hasText:'451'}).waitFor();
  await check();
  assert.equal(queries.at(-1).rows.length,451);
  assert.equal(await q('[data-gco-example="gc"]').textContent(),'GC-1001');
  assert.equal(await q('[data-gco-example="phone"]').textContent(),'+12025550160');
  await q('[data-gco-filter=shared]').click();
  assert.equal(await q('[data-gco-filter=shared]').getAttribute('aria-pressed'),'true');
  const checkTotals=p.waitForEvent('dialog').then(async d=>{
    const message=d.message();
    await d.dismiss();
    assert(message.includes('New 451, replacements 0, rows with shared numbers 451'));
  });
  await Promise.all([checkTotals,apply.click()]);
  assert(!queries.some(x=>x.apply));
  assert.equal(await q('[data-gco-result] .gco-row').count(),50);
  for (const [lang,width,theme] of [['ckb',320,'dark'],['ar',375,'light'],['en',1280,'light'],['en',390,'dark']]) {
    await p.setViewportSize({width,height:824});
    await setSiteLanguage(p,lang);
    await p.evaluate(t=>{if(document.documentElement.dataset.gcTheme!==t)document.querySelector('button[data-staff-theme]').click()},theme);
    await get('pages').scrollIntoViewIfNeeded();
    const spill=await p.locator('#gcoModal').evaluate(el=>[el,...el.querySelectorAll('.gco-modal,.gco-body,.gco-card,.gco-columns,.gco-row,.gco-state,.gco-pages,.gco-phone')]
      .filter(e=>e.clientWidth && e.scrollWidth>e.clientWidth+3).map(e=>[e.className,e.scrollWidth,e.clientWidth]).slice(0,4));
    assert.deepEqual(spill,[],lang+' contact preview at '+width);
    await shot(width);
  }
  for(let i=0;i<9;i++)await q('[data-gco-page="1"]').click();
  assert.equal(await q('[data-gco-result] .gco-row').count(),1);
  assert.match(await get('result').textContent(),/GC-1451/);
  assert(await q('[data-gco-page="1"]').isDisabled());
  await q('[data-gco-filter=new]').click();
  assert.equal(await q('[data-gco-result] .gco-row').count(),50);
  await paste.fill(original);
  assert.equal(await apply.count(),0);
  await check();
  await save(false);
  assert(!queries.some(x=>x.apply));
  dir(204).phone='+12025550177';
  await save(true);
  await p.locator('#gcToast').filter({hasText:'Review the list again'}).waitFor();
  assert.equal(await apply.count(),0);
  blocked();
  dir(204).phone=null;
  await check();
  const reviewed=queries.at(-1);
  await save(true);
  await get('to-accounts').waitFor();
  assert.equal(queries.at(-1).apply,true);
  assert.match(queries.at(-1).review_id,/^[a-f0-9]{64}$/);
  assert.deepEqual(queries.at(-1).rows,reviewed.rows);
  const writes=()=>fixtures.__writes.filter(x=>x.table==='customer_directory'&&x.op==='update');
  assert.deepEqual(writes().map(x=>x.v.phone),['+12025550174']);
  truncated=true;
  await check();
  await save(true);
  await p.locator('#gcToast').filter({hasText:'Save unconfirmed'}).waitFor();
  assert.equal(await apply.count(),0);
  assert.equal(await get('to-accounts').count(),0);
  assert.equal(writes().length,2);
  truncated=false;
  await p.keyboard.press('Escape');
  await openAll(p);
  await get('categories').selectOption('no_phone');
  const inline=q('[data-gco-phone="'+id(204)+'"]');
  await inline.locator('input').fill('+12025550178');
  await inline.locator('button').click();
  await inline.waitFor({state:'detached'});
  assert.deepEqual(queries.slice(-2).map(x=>x.apply),[false,true]);
  assert.equal(writes().at(-1).v.phone,'+12025550178');
  await p.keyboard.press('Escape');
  await p.locator('[data-gco-open=phones]').first().click();
  await paste.fill(original);
  await check();
  await p.evaluate(()=>{window.gcStaffIdentity=null;window.dispatchEvent(new Event('gc:staff-verified'))});
  await p.locator('#gcoModal').waitFor({state:'detached'});
  assert.deepEqual(errors,[]);
  await p.context().close();
  setup();
  console.log('Quoted CSV, mixed input and ambiguous contacts checked. 451 rows, three languages, concurrent edits, uncertain saves, inline entry and account loss passed.');
}
// The list of all customers opens from the list of customers with goods.
const openAll=async p=>{
  await p.locator('.customer-control-hero [data-gco-open=accounts]').click();
  await p.locator('#gcoModal [data-gco-open=invites]').click();
};
async function checkPendingLinks(){
  setup();
  const now=Date.now(), stamp=hours=>new Date(now+hours*3600000).toISOString();
  const pending=[38,6,55,50,72].map((h,i)=>{
    dir(100+i).auth_user_id='existing-'+i;
    return {id:id(510+i),directory_customer_id:id(100+i),phone:dir(100+i).phone,created_at:stamp(h-168),
      expires_at:stamp(h),used_at:null,revoked_at:null};
  });
  fixtures.customer_activation_links.push(...pending);
  const {page:p,errors,context}=await staffPage(browser,{tab:'customers',width:390,
    timezoneId:'America/Los_Angeles',beforeNavigate:prepare});
  p.setDefaultTimeout(10000);
  const q=s=>p.locator('#gcoModal '+s),get=id=>q('[data-gco-'+id+']');
  try{
    await setSiteLanguage(p,'en');
    await openAll(p);
    await get('small').click();
    await get('q').fill('GC-100');
    assert.equal(await get('pick').count(),0,'no previous or pending invites in a first-time group');
    await get('q').fill('');
    await get('small').click();
    await get('categories').selectOption('invited');
    const codes=()=>q('.gco-who b').allInnerTexts();
    assert.deepEqual(await codes(),['GC-101','GC-100','GC-103','GC-102','GC-104']);
    assert.equal(await q('.gco-row .gco-soon').count(),1);
    const date=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Baghdad',year:'numeric',month:'2-digit',day:'2-digit',
      hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(pending[1].expires_at));
    assert.equal((await q('.gco-state small bdi').first().innerText()).replace(',',''),date.replace(',',''));
    assert.equal(await get('wa').count()+await get('copy').count(),0);
    for(const [lang,width,theme] of [['ckb',320,'dark'],['ar',375,'light'],['en',390,'dark'],['en',1120,'light']]){
      await p.setViewportSize({width,height:838});
      await setSiteLanguage(p,lang);
      await p.evaluate(t=>{if(document.documentElement.dataset.gcTheme!==t)document.querySelector('button[data-staff-theme]').click()},theme);
      // A link that ends within a day stands out from the other expiry dates.
      const tone=s=>q('.gco-state '+s).first().evaluate(async el=>{
        await Promise.all(el.getAnimations().map(a=>a.finished));return getComputedStyle(el).color;
      });
      assert.notEqual(await tone('.gco-soon'),await tone('.gco-expiry'),lang+width+' '+theme+' expiry warning looks like a plain date');
      const spill=await q('.gco-invites').evaluate(el=>[el,...el.querySelectorAll('.gco-row,.gco-toolbar,.gco-link-status,button,.gco-state')]
        .filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+3).map(e=>e.className));
      assert.deepEqual(spill,[],lang+width);
      if(process.env.GC_WORK_SHOTS)await p.screenshot({path:process.env.GC_WORK_SHOTS+'/pending-'+width+'.png'});
    }
    const refresh=get('link-refresh'),status=get('link-status');
    await get('pick').first().check();
    assert.equal(await refresh.isVisible(),false);
    await get('clear').click();
    mode='read-error';
    await refresh.click();
    await status.filter({hasText:'Refresh failed'}).waitFor();
    assert.equal(await get('pick').first().isDisabled(),true);
    assert.equal((await codes()).length,5);
    mode='ok';
    pending[0].used_at=stamp(-0.5);
    pending[1].revoked_at=stamp(-0.5);
    await refresh.click();
    await status.filter({hasText:'New activations 1'}).waitFor();
    assert.match(await status.innerText(),/Pending activation 3/);
    assert.equal(await q('[data-gco-filter=closed] b').innerText(),'1');
    assert.equal(await q('[data-gco-filter=expired] b').innerText(),'0');
    assert.deepEqual(await codes(),['GC-103','GC-102','GC-104']);
    assert.equal(await get('pick').first().isEnabled(),true);
    // The number was wrong: the link that went there opens nothing any more, and a new one can be sent.
    dir(103).phone='+12025550999';
    await refresh.click();
    await status.filter({hasText:'Pending activation 2'}).waitFor();
    assert.deepEqual(await codes(),['GC-102','GC-104']);
    assert.equal(await q('[data-gco-filter=closed] b').innerText(),'2');
    await q('[data-gco-filter=closed]').click();
    assert.deepEqual((await codes()).sort(),['GC-101','GC-103']);
    assert.equal(await q('.gco-row').filter({hasText:'GC-103'}).locator('[data-gco-pick]').isEnabled(),true);
    assert.match(await q('.gco-row').filter({hasText:'GC-103'}).innerText(),/Link unavailable/);
    assert.equal(fixtures.__writes.length+fixtures.__authAdmin.filter(a=>a.op!=='list').length+batches.length,0);
    assert.deepEqual(await p.evaluate(()=>window.handoffs),[]);
    assert.deepEqual(errors,[]);
    console.log('Pending invitations sort by Baghdad expiry. Read-only refresh distinguishes activation, revocation and a failed check');
  }finally{mode='ok';await context.close();setup()}
}
// The existing in-memory stub records writes instead of persisting them.
// Apply its bind/insert and claim responses only to the local fixture.
let kept=[];
function keepWrites(){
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
  return inserted;
}
try {
  await checkPendingLinks();
  await checkPhoneReview();
  const {page:p,errors}=await staffPage(browser,{tab:'customers',width:390,beforeNavigate:prepare});
  p.setDefaultTimeout(11000);
  const q=s=>p.locator('#gcoModal '+s), get=id=>q('[data-gco-'+id+']');
  const shot=async name=>{
    if(process.env.GC_WORK_SHOTS) await p.screenshot({path:process.env.GC_WORK_SHOTS+'/'+name+'.png'});
  };
  const open=async()=>{await openAll(p);await get('categories').waitFor()};
  const filter=async value=>get('categories').selectOption(value);
  const confirm=async (yes=true)=>{
    const answer=p.waitForEvent('dialog').then(async d=>{assert.equal(d.type(),'confirm');if(yes)await d.accept();else await d.dismiss()});
    await Promise.all([answer,get('create').click()]);
  };
  const fit=async desc=>{
    assert.deepEqual(await p.evaluate(wrongBadgesIn,'#gcoModal'),[],desc+' badges');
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
  await get('small').click();
  assert.equal(await get('categories').isVisible(),false);
  assert.equal(await get('select').isVisible(),false);
  await get('select').evaluate(el=>el.click());
  assert.equal(await q('[data-gco-pick]:checked').count(),0);
  for(const n of [201,204,205,206,207]){
    await get('q').fill('GC-'+n);
    assert.equal(await get('pick').count(),0);
  }
  await get('q').fill('');
  await get('small').click();
  assert.equal(await get('select').isVisible(),true);
  await get('small').click();
  const choose=async number=>q('[data-gco-pick="'+id(number)+'"]').check();
  for(const i of [100,101,102,103])await choose(i);
  // A ticked customer stands out from the rest of the list in both themes.
  const look=row=>row.evaluate(async el=>{
    await Promise.all(el.getAnimations().map(a=>a.finished));
    const s=getComputedStyle(el);return s.backgroundColor+' / '+s.borderTopColor;
  });
  const useTheme=async theme=>{
    await p.evaluate(t=>{if(document.documentElement.dataset.gcTheme!==t)document.querySelector('button[data-staff-theme]').click()},theme);
    await p.waitForFunction(t=>document.documentElement.dataset.gcTheme===t,theme);
  };
  for(const theme of ['light','dark']){
    await useTheme(theme);
    const ticked=await look(q('.gco-row:has([data-gco-pick]:checked)').first());
    const plain=await look(q('.gco-row:has([data-gco-pick]:not(:checked))').first());
    assert.notEqual(ticked,plain,theme+' ticked row looks like the others');
  }
  await get('q').fill('GC-١٠٤');
  await choose(104);
  await get('q').fill('GC-105');
  assert.equal(await get('pick').isDisabled(),true);
  await get('q').fill('');
  await q('[data-gco-pick="'+id(103)+'"]').uncheck();
  assert.equal(await q('[data-gco-pick="'+id(105)+'"]').isEnabled(),true);
  await choose(103);
  await get('create').click();
  assert.equal(await get('pick').count(),0,'only consent checkboxes remain in review');
  assert.equal(await get('confirm').count(),5);
  const approvals=q('[data-gco-confirm]:checked');
  assert.equal(await approvals.count(),0);
  assert.equal(await get('create').isDisabled(),true);
  await get('confirm').first().check();
  await get('clear').click();
  await get('create').click();
  assert.equal(await approvals.count(),0,'editing the group resets its checks');
  for(let i=0;i<4;i++)await get('confirm').nth(i).check();
  assert.equal(await get('create').isDisabled(),true);
  for(const [lang,width,theme] of [['ckb',320,'dark'],['ar',375,'light'],['en',1366,'light'],['en',390,'dark']]){
    await p.setViewportSize({width,height:824});
    await setSiteLanguage(p,lang);
    await p.evaluate(t=>{if(document.documentElement.dataset.gcTheme!==t)document.querySelector('button[data-staff-theme]').click()},theme);
    await get('create').filter({hasText:'5'}).waitFor();
    assert.equal(await get('confirm').count(),5);
    assert.equal(await approvals.count(),4);
    await shot('review-'+width);
    await fit(lang+width);
  }
  // In both themes a confirmed customer stands out from one still to confirm,
  // and Create does not look ready until the whole group is confirmed.
  await p.mouse.move(0,0);
  const waiting={};
  for(const theme of ['light','dark']){
    await useTheme(theme);
    const confirmed=await look(q('.gco-row:has([data-gco-confirm]:checked)').first());
    const open=await look(q('.gco-row:has([data-gco-confirm]:not(:checked))').first());
    assert.notEqual(confirmed,open,theme+' confirmed row looks like the others');
    waiting[theme]=await look(get('create'));
  }
  assert.equal(fixtures.__writes.length,0);
  await get('confirm').last().check();
  assert.equal(await get('create').isEnabled(),true);
  await p.mouse.move(0,0);
  for(const theme of ['light','dark']){
    await useTheme(theme);
    assert.notEqual(await look(get('create')),waiting[theme],theme+' Create looks the same before and after the group is confirmed');
  }
  await confirm(false);
  assert.equal(batches.length,0);
  await get('confirm').first().uncheck();
  assert.equal(await get('create').isDisabled(),true);
  await get('confirm').first().check();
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
  // WhatsApp buttons keep the WhatsApp green of this dialog's own stylesheet in both themes.
  await p.mouse.move(0,0);
  for(const theme of ['light','dark']){
    await useTheme(theme);
    const [image,color]=await get('wa').first().evaluate(el=>{const s=getComputedStyle(el);return [s.backgroundImage,s.color]});
    assert.deepEqual([/^linear-gradient\(/.test(image),image.match(/rgba?\([^)]*\)/g),color],
      [true,['rgb(94, 227, 160)','rgb(37, 211, 102)'],'rgb(3, 32, 15)'],theme+' WhatsApp button: '+image);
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
  // Closing asks nothing and loses no link: whatever the server still counts as open is there again.
  await get('sent').first().click();
  kept=keepWrites();
  const asked=[];
  p.on('dialog',d=>{asked.push(d.message());d.dismiss()});
  await get('close').click();
  await p.locator('#gcoModal').waitFor({state:'detached'});
  await open();
  assert.equal(await get('sent').count(),5,'the links wait at the top of the list');
  assert.equal(await sent(),1);
  assert.match(await get('next').innerText(),/GC-101/);
  await get('next').click();
  assert.equal((await p.evaluate(()=>window.handoffs)).length,3);
  assert.equal(batches.length,4,'nothing was made again');
  // A link the server no longer counts as open is not offered.
  fixtures.customer_activation_links.find(l=>l.directory_customer_id===id(102)).revoked_at=new Date().toISOString();
  await get('close').click();
  await open();
  await filter('session');
  assert.equal(await get('sent').count(),4);
  assert.deepEqual(asked,[]);
  await p.evaluate(()=>{window.gcStaffIdentity=null;window.dispatchEvent(new Event('gc:staff-verified'))});
  await p.locator('#gcoModal').waitFor({state:'detached'});
  assert.deepEqual(errors,[]);
  assert.deepEqual(unexpected,[]);
} finally {await browser.close()}

// Every link opens exactly one account, once.
fixtures.customer_activation_links.find(l=>l.directory_customer_id===id(102)).revoked_at=null;
assert.equal(new Set(kept.map(w=>w.v.auth_user_id)).size,5);
assert.equal(new Set(kept.map(w=>w.v.token_hash)).size,5);
// Once the number is corrected, the message that went to the wrong one shows nothing and sets no password.
{
  const token=new URL(issued[0].link).hash.slice('#activate='.length),number=dir(100).phone;
  dir(100).phone='+12025550998';
  for(const body of [{action:'peek',token},{action:'set',token,password:randomUUID()+'a9Z'}]) {
    const old=fixtures.__authAdmin.length,reply=await request(activation,body,'');
    assert.equal(reply.status,410);
    assert.equal(reply.body.code,'link_expired');
    assert(!JSON.stringify(reply.body).includes('GC-100'));
    assert.equal(fixtures.__authAdmin.length,old,body.action);
  }
  dir(100).phone=number;
}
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
