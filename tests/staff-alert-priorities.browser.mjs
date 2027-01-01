// Exercise the deployed scripts with synthetic staff and a local, typed inbox.
// Network writes are intercepted, including attempts to open an untrusted URL.
import assert from 'node:assert/strict';
import {staffProfile} from './harness/mock-supabase.mjs';
import {launchStaffBrowser,staffPage,setSiteLanguage} from './harness/staff-page.mjs';
import {unreadableIn} from './harness/readable.mjs';
const owner=staffProfile(), id=n=>'abcd0000-0000-4000-8000-'+String(n).padStart(12,'0');
const date=n=>new Date(Date.UTC(2027,0,1,9,-n)).toISOString();
const quote={id:id(57),customer_name:'نمونە',request_type:'quote',created_at:date(1),status:'pending',
  origin_key:'dubai',dest_key:'erbil',transport_mode:'land'};
const alert=(n,priority=false)=>({id:id(n),created_at:date(n),title:'باری '+n+' · دوبەی بۆ هەولێر',
  body:'زانیاریی بارەکە نوێ کرایەوە.',source:'staff',unread:true,priority});
const personal={...alert(10),source:'personal',entity_type:'quote_request',entity_id:quote.id,
  title:'داواکاریی نوێی نرخ',body:'دوبەی بۆ هەولێر',created_at:date(0),action_url:'https://example.invalid/ignored'};
const entries=[personal,...Array.from({length:10},(_,i)=>alert(i+1)),alert(11,true)];
entries[4].title='<b id="not-html">Test</b>';
entries[4].body='ABCDEFGH'.repeat(12);
const posts=[],calls=[],work=[];
let wrongReply=false,broken='',workDown=false;
function ops(url,request){
  if(request.method()==='POST'){
    const sent=request.postDataJSON();
    posts.push(sent);
    const row=entries.find(x=>x.id===sent.data.id&&x.source===sent.data.source);
    if(!row)return {ok:false};
    row.unread=false;
    return {staff_id:owner.id,source:wrongReply?'other':row.source,id:row.id,ok:true};
  }
  const args=url.searchParams;
  if(args.get('kind')!=='alerts')return {items:[]};
  const filter=args.get('inbox'),before=args.get('before'),source=args.get('source');
  calls.push({filter,before,source,v:args.get('v')});
  const unread=entries.filter(x=>x.unread),mine=entries.filter(x=>x.source==='personal');
  const priority=unread.filter(x=>x.priority);
  const all=filter==='unread'?[...entries].sort((a,b)=>Number(b.priority)-Number(a.priority)):entries;
  const start=before?all.findIndex(x=>x.id===before&&x.source===source)+1:0;
  const page=all.slice(start).filter(x=>filter==='all'||(filter==='unread'&&x.unread)||
    (filter==='priority'&&x.priority&&x.unread)||(filter==='personal'&&x.source==='personal'));
  const result={version:2,staff_id:owner.id,filter,before,before_source:source,total:entries.length,
    unread:unread.length,priority:priority.length,personal:mine.length,personal_unread:mine.filter(x=>x.unread).length,
    latest:entries[0]?.created_at??null,items:page.slice(0,8),more:page.length>8};
  if(broken==='owner')result.staff_id=id(902);
  if(broken==='counts')result.priority=99;
  if(broken==='page')result.items=[];
  return result;
}
function queue(url,req){
  const q=req.postDataJSON().p_request;
  work.push(q);
  if(workDown)return {};
  const rows=['shortage','overage','recipient'].map((kind,n)=>({
    kind,subject:id(100+n),scope:'hawler',version:String(n),revision:0,label:'Load '+n,state:'new',
    facts:{gc:'GC-101',stickers:2,carriers:0,expected:5,actual:n?6:3},late:n===0
  }));
  const list=q.filter==='shortage'?rows.slice(0,1):rows;
  return {rows:list,total:list.length,checked_at:date(0),page:0,
    counts:{active:3,mine:1,late:1,unassigned:2,recipients:1,missing_scans:2,surplus_labels:1}};
}
const overrides={'fn:operations-v4/':ops,'fn:customer-requests/':{items:[quote]},'rest:rpc/gc_work_queue':queue,
  'fn:account-admin/':(url,request)=>{
    if(request.method()==='POST'||url.searchParams.get('kind')==='notification')posts.push('unexpected account read or write');
    return {items:[]};
  }};
const browser=await launchStaffBrowser();
try{
  const {page:p,context,errors}=await staffPage(browser,{tab:'overview',overrides});
  p.setDefaultTimeout(15000);
  const inbox=p.locator('#gcStaffInbox'),rows=inbox.locator('article'),bell=p.locator('.ws-alert bdi');
  const ready=()=>inbox.locator('[data-staff-filter][aria-pressed="true"]').waitFor().then(()=>
    p.locator('#gcStaffInbox[aria-busy=false]').waitFor());
  const tab=async f=>{await inbox.locator('[data-staff-filter="'+f+'"]').click();await ready()};
  const go=async f=>{await inbox.locator('[data-staff-go="'+f+'"]').first().click();await ready()};
  const mark=async row=>{await row.locator('[data-staff-read]').click();await ready()};
  await p.locator('.ws-notice').click();
  const link=p.locator('[data-focus-alert="staff/'+id(11)+'"]');
  await link.waitFor();
  assert.equal(await bell.innerText(),'12');
  await link.click();await ready();
  await inbox.locator('.gc-alert-work-head').waitFor();
  assert.ok(await rows.first().evaluate(el=>el.classList.contains('selected')&&el.classList.contains('important')));
  assert.equal(await rows.count(),8);
  assert.equal(await inbox.locator('[data-open-quote]').count(),1);
  assert.equal(await inbox.locator('#not-html,a').count(),0);
  assert.equal(await inbox.locator('[data-staff-filter="priority"] bdi').innerText(),'1');
  assert.deepEqual(posts,[]);
  await inbox.locator('.gc-alert-work-head').click();
  const shortage=inbox.locator('[data-inbox-work="shortage"]');
  assert.equal(await shortage.locator('bdi').innerText(),'2');
  for(const [lang,width,theme] of [['ckb',390,'dark'],['ar',320,'dark'],['en',320,'light'],['ckb',375,'light'],['ar',768,'light'],['en',1280,'dark']]){
    await p.setViewportSize({width,height:844});
    await setSiteLanguage(p,lang);
    await p.evaluate(t=>{if(document.documentElement.dataset.gcTheme!==t)document.querySelector('button[data-staff-theme]').click()},theme);
    await p.waitForFunction(t=>document.documentElement.dataset.gcTheme===t,theme);
    await p.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))});
    const bad=await inbox.evaluate(el=>[el,...el.querySelectorAll('article,button')].filter(n=>n.offsetWidth&&(
      n.scrollWidth>n.clientWidth+2||n.getBoundingClientRect().right>innerWidth+1||n.getBoundingClientRect().left< -1||
      (n.matches('button')&&n.offsetHeight<44))).map(n=>[n.className,n.clientWidth,n.scrollWidth,n.offsetHeight]));
    assert.deepEqual(bad,[],lang+' '+theme+' '+width+' clipped controls '+JSON.stringify(bad));
    assert.deepEqual(await p.evaluate(unreadableIn,'#gcStaffInbox'),[],lang+' '+theme+' '+width+' contrast');
  }
  await p.setViewportSize({width:390,height:844});
  await shortage.click();
  const dialog=p.locator('dialog[data-work="work-queue"][open]');
  await dialog.locator('[data-queue-filter]').waitFor();
  assert.equal(await dialog.locator('[data-queue-filter]').inputValue(),'shortage');
  assert.equal(work.at(-1).filter,'shortage');
  workDown=true;
  await dialog.locator('[data-gb-close]').click();
  await inbox.locator('[data-retry-work]').waitFor();
  assert.equal(await bell.innerText(),'12');
  workDown=false;
  await inbox.locator('[data-retry-work]').click();
  await shortage.waitFor();
  assert.ok(work.every(x=>x.action==='list'));
  await inbox.locator('.gc-alert-work-head').click();
  await tab('priority');
  assert.equal(await rows.count(),1);
  await mark(rows.first());
  assert.equal(await rows.count(),0);
  assert.match(await inbox.locator('[role=status]').innerText(),/No unread priority/);
  assert.equal(await bell.innerText(),'11');
  await tab('personal');
  await rows.first().locator('[data-staff-read]').evaluate(b=>{b.click();b.click()});
  await ready();
  assert.deepEqual(posts,[{action:'staff_inbox_read',data:{id:id(11),source:'staff'}},
    {action:'staff_inbox_read',data:{id:id(10),source:'personal'}}]);
  assert.equal(await bell.innerText(),'10');
  assert.equal(await rows.count(),1);
  assert.equal(await inbox.locator('[data-staff-read]').count(),0);
  await tab('unread');
  await go('more');
  assert.equal(await rows.count(),2);
  assert.equal(calls.at(-1).source,'staff');
  assert.equal(calls.at(-1).before,id(8));
  assert.equal(await rows.last().locator('[data-staff-read]').getAttribute('data-staff-read'),id(10),'identical UUID in other source is untouched');
  await go('prev');
  wrongReply=true;await mark(rows.first());
  assert.ok(await rows.first().locator('[data-staff-read]').isDisabled());
  assert.equal(posts.length,3);
  wrongReply=false;await go('refresh');
  assert.equal(posts.length,3,'refresh never repeats an uncertain acknowledgement');
  assert.equal(await bell.innerText(),'9');
  for(broken of ['owner','counts','page']){
    await go('refresh');
    assert.equal(await bell.innerText(),'!');
    assert.ok(await rows.first().locator('[data-staff-read]').isDisabled());
    assert.ok(await p.locator('#gcDubaiAlertSearch').isVisible());
  }
  broken='';await go('refresh');
  assert.equal(await bell.innerText(),'9');
  entries.unshift({...alert(88),created_at:date(-2)});
  const firstText=await rows.first().innerText();
  await p.evaluate(()=>{
    const now=Date.now;
    Date.now=()=>now()+61000;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await inbox.locator('[role=status] [data-staff-go=refresh]').waitFor();
  assert.equal(await rows.first().innerText(),firstText,'foreground counts never replace the row being read');
  assert.equal(await bell.innerText(),'10');
  await go('refresh');
  assert.notEqual(await rows.first().innerText(),firstText);
  await tab('all');
  await inbox.locator('[data-open-quote]').click();
  await p.locator('.gc-target-request').waitFor();
  assert.equal(await p.locator('.gc-target-request').getAttribute('data-request-id'),quote.id);
  assert.equal(posts.length,3,'open request does not acknowledge, decide or send');
  assert.ok(calls.every(c=>c.v==='2'));
  assert.deepEqual(errors,[]);
  await context.close();
  entries.splice(0);
  for(const role of ['finance','delivery']){
    const run=await staffPage(browser,{tab:'requests',overrides:{...overrides,
      'fn:staff-auth-verify':{authorized:true,staff:{...owner,role}}}});
    await run.page.locator('#alertsBadge').filter({hasText:'0'}).waitFor({state:'attached'});
    assert.equal(calls.at(-1).filter,'summary');
    await run.page.locator('.ws-alert').click();
    await run.page.locator('#gcStaffInbox[aria-busy=false] [data-staff-filter=unread]').waitFor();
    assert.equal(await run.page.locator('[data-staff-filter=personal]').count(),role==='finance'?0:1);
    if(role==='delivery')assert.equal(await run.page.locator('.gc-alert-work-head,[data-retry-work]').count(),0);
    assert.deepEqual(run.errors,[]);
    await run.context.close();
  }
  console.log('Staff alerts passed for the combined bell, focused actions, scoped work, errors and safe read acknowledgements.');
}finally{await browser.close()}
