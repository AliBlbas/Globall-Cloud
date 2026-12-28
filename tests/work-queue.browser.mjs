// The review register is isolated from production, including all writes.
// Test the UI and actual scanner integration with synthetic identities.
import assert from 'node:assert/strict';
import { launchStaffBrowser, openLoad, setSiteLanguage, staffPage } from './harness/staff-page.mjs';
import { staffProfile } from './harness/mock-supabase.mjs';

const browser=await launchStaffBrowser();
const owner=staffProfile(), id=i=>'50000000-0000-4000-8000-'+String(i).padStart(12,'0');
const messages=[], reads=[], calls=[], hits=[];
const label='GCN-7F3A09C2-C003', lastLabel='49000000000071';
const prior={revision:1,action:'assign',author:'Fixture staff',owner_name:'Fixture staff',deadline:'2026-06-02T15:00:00Z',
  note:'<b id="injection">Plain text</b>',recorded_at:'2026-06-02T11:00:00Z'};
const user={name:'Fixture staff',id:owner.id};
const rows=['recipient','mismatch','cost','cash','inventory','stock','delay','proof','shortage','overage'].map((kind,i)=>({
  kind,subject:id(i),revision:0,version:'v'+i,label:'<b>LOAD</b> '+i,scope:i===3?'unassigned':i<3?'dubai':'hawler',
  facts:{expected:100,actual:99,gc:'GC-340',stickers:4,carriers:2,quantity:true,price:true,day:'2026-06-02',amount:11500,currency:'IQD',
    missing:1,extra:3,started:'2026-06-02T10:00:00Z',receiver:true,since:'2026-06-02T10:00:00Z'},
  state:i===7?'pending':'new',responsible:i===7?id(31):null,owner_name:i===7?'Other staff':null,
}));
// Fixed server clock, independent of the phone running the suite.
const checked='2026-06-04T12:00:00Z';
rows[0].facts.source_at='2026-06-02T09:00:00Z';
rows[0].facts.last_action_at='2026-06-04T11:45:00Z';
rows[1].deadline='2026-06-04T10:48:00Z';rows[1].late=true;
rows[2].facts.review_page=2;
rows[2].deadline='2026-06-04T12:27:00Z';
rows[2].facts.source_at='not-a-timestamp';
const trialUnits=[{tracking_number:label,kind:'sticker'},
  ...Array.from({length:151},(_,i)=>({tracking_number:'PREVIEW-'+(i+7000),kind:'sticker'})),
  {tracking_number:lastLabel,kind:'carrier'}];
const reply=(_,req)=>{
  const p=req.postDataJSON().p_request;
  calls.push(p);
  if(p.action==='list'){
    let items=p.tracking===label?[rows[0],rows[8]]:p.tracking===lastLabel?[rows[0]]:p.tracking?[]:rows;
    if(p.tracking==='STALE-READ')return {rows,counts:{},page:0,total:rows.length};
    if(p.tracking==='WRONG-SCOPE')items=[rows[2]];
    if(p.tracking==='MOVED-ITEM')items=[rows[0]];
    if(p.branch!=='all')items=items.filter(x=>x.scope===p.branch);
    const counts={active:items.length,mine:0,late:0,unassigned:Math.max(0,items.length-1),
      recipient_labels:items.filter(x=>['recipient','mismatch'].includes(x.kind)).length*6,
      missing_scans:Number(items.includes(rows[8])),surplus_labels:Number(items.includes(rows[9]))};
    if(p.filter==='recipients')items=items.filter(x=>['recipient','mismatch'].includes(x.kind));
    if(['shortage','overage'].includes(p.filter))items=items.filter(x=>x.kind===p.filter);
    return {tracking:p.tracking,checked_at:checked,page:p.page,counts,rows:items,total:items.length};
  }
  if(p.action==='history')return {page:p.page,events:[{...prior,kind:'recipient',subject:id(1),scope:'dubai'}]};
  const row=rows.find(x=>x.subject===p.subject);
  if(!row)return {};
  if(p.action==='detail'&&p.tracking==='MOVED-ITEM')return {};
  if(p.action==='detail')return {
    row,tracking:p.tracking,manage:true,mine:row.responsible===owner.id,can_review:row.responsible!==owner.id,can_reopen:true,
    choices:[user],now:new Date().toISOString(),events:[prior],details:row.kind==='recipient'?
      {name:'<em>Sample</em>',units:trialUnits}:null,
  };
  messages.push(p);
  if(p.action==='assign'){
    row.state='assigned';row.responsible=p.responsible;row.owner_name=user.name;row.deadline=p.deadline;
  }else if(p.action==='propose')row.state='pending';
  else if(p.action==='approve')row.state='reviewed';
  else if(p.action==='reopen')row.state='assigned';
  else if(p.action==='return')row.state='returned';
  row.revision+=1;
  return {saved:true,revision:row.revision};
};
const setup=page=>{page.on('request',req=>{
  if(req.url().includes('/app/staff-work-queue.js'))reads.push(req.url());
  if(req.method()==='POST'&&req.url().includes('/functions/v1/cargo-loads'))hits.push(req.url());
});};
// One search can point to several checks on one line. Only a complete
// response for the current branch may produce actionable task buttons.
async function checkLineGrouping(){
  const requests=[];
  const cases=[rows[0],rows[9],rows[8]].map((row,i)=>({...row,
    scope:i===2?'hawler':'dubai',load_id:id(700),subject:id(110),label:'<b>FIXTURE</b> D-1',
    facts:[{carriers:25,stickers:0},{expected:1,actual:25},{expected:25,actual:0}][i],
  }));
  let malformed=false;
  const handler=(_,req)=>{
    const a=req.postDataJSON().p_request;
    requests.push(a);
    if(a.action==='detail')return {row:cases.find(x=>x.kind===a.kind),tracking:a.tracking,
      choices:[],events:[],now:new Date().toISOString(),manage:true,can_review:true};
    const grouped=a.filter==='lines';
    const selected=cases.filter(x=>a.branch==='all'||a.branch===x.scope);
    const items=selected.map(x=>({...x,line_tasks:malformed?3:selected.length}));
    return {rows:items,total:grouped?1:items.length,page:a.page,tracking:a.tracking,by_line:grouped,
      checked_at:new Date().toISOString(),counts:{active:items.length,line_checks:items.length,line_loads:1,line_count:1}};
  };
  const {page:p,errors,context}=await staffPage(browser,{tab:'alerts',width:390,
    overrides:{'rest:rpc/gc_work_queue':handler}});
  p.setDefaultTimeout(11000);
  const d=p.locator('dialog[data-work="work-queue"][open]'),q=s=>d.locator(s);
  const settle=()=>q('.gb-body:not([aria-busy]) [data-work-refresh]').waitFor();
  const tap=async selector=>{await q(selector).click();await settle()};
  try{
    await p.locator('[data-tool="work-queue"]').first().click();
    await settle();
    assert.deepEqual((await q('[data-line-counts] bdi').allInnerTexts()),['1','1','3']);
    assert.equal(await q('[data-work-filter="active"] strong').innerText(),'3');
    await tap('[data-by-line]');
    const input=q('[data-find-form] input'), handle=await input.elementHandle();
    await input.fill('LINE-CHECK-14');
    await input.press('Enter');
    await p.waitForFunction(e=>!e.isConnected,handle);
    await settle();
    assert.equal(await q('[data-cargo-line]').count(),1);
    assert.equal(await q('[data-cargo-line] h3 b').count(),0);
    assert.equal(await q('[data-cargo-line] p').count(),1);
    assert.deepEqual(await q('.gw-line-qty').allInnerTexts(),['25','24','25']);
    for(const [w,lang] of [[320,'ckb'],[375,'ar'],[390,'en'],[768,'ar'],[1366,'en']]){
      await p.setViewportSize({width:w,height:818});
      await setSiteLanguage(p,lang);
      await p.waitForFunction(l=>document.querySelector('dialog[data-work="work-queue"]').lang===l,lang);
      const spill=await d.evaluate(el=>[el,...el.querySelectorAll('h3,button,.gb-form,.gw-line,.gb-body')]
        .filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+3).map(e=>e.className));
      assert.deepEqual(spill,[],lang+w);
      assert.equal(await q('.gw-line-action').count(),3);
    }
    for(const [i,x] of cases.entries()){
      await tap('[data-work-row="'+i+'"]');
      assert.equal(requests.at(-1).kind,x.kind);
      assert.equal(requests.at(-1).subject,x.subject);
      assert.equal(requests.at(-1).tracking,'LINE-CHECK-14');
      await tap('[data-work-back]');
      assert.equal(requests.at(-1).filter,'lines');
      await p.waitForFunction(n=>document.activeElement?.dataset.workRow===String(n),i);
    }
    await q('[data-queue-branch]').selectOption('hawler');await settle();
    assert.equal(await q('.gw-line-action').count(),1);
    assert.equal(await q('.gw-line p').count(),0);
    await tap('[data-by-line]');
    assert.equal(requests.at(-1).filter,'active');
    assert.equal(requests.at(-1).branch,'hawler');
    assert.equal(await q('[data-cargo-line]').count(),0);
    malformed=true;
    await tap('[data-by-line]');
    assert.equal(await q('[data-work-row]').count(),0);
    assert.equal(await q('.gb-warn').count(),1);
    malformed=false;
    await tap('[data-work-refresh]');
    assert.equal(await q('.gw-line-action').count(),1);
    assert.ok(requests.every(x=>['list','detail'].includes(x.action)));
    assert.deepEqual(errors,[]);
    console.log('✓ A carton with 25 labels stays on one line. Checks, focus and branch scope survive navigation. Partial groups cannot be opened');
  }finally{await context.close()}
}
try {
  await checkLineGrouping();
  const {page:p,errors}=await staffPage(browser,{tab:'loads-dubai',width:390,beforeNavigate:setup,overrides:{'rest:rpc/gc_work_queue':reply}});
  p.setDefaultTimeout(11000);
  const dialog=p.locator('dialog[data-work="work-queue"][open]'), q=s=>dialog.locator(s);
  const ready=()=>q('.gb-body:not([aria-busy]) [data-work-refresh]').waitFor();
  const go=async s=>{await q(s).first().click();await ready()};
  const shot=async name=>{
    if(process.env.GC_WORK_SHOTS)await p.screenshot({path:process.env.GC_WORK_SHOTS+'/'+name+'.png'});
  };
  const fit=async note=>{
    const spill=await dialog.evaluate(el=>[el,el.querySelector('.gb-body'),...el.querySelectorAll('.gb-form,.gb-form input,.gb-cell,button,td')].filter(x=>x?.clientWidth>0&&x.scrollWidth>x.clientWidth+3&&!['INPUT'].includes(x.tagName)).map(x=>[x.tagName,x.className,x.clientWidth,x.scrollWidth]));
    assert.deepEqual(spill,[],note);
  };
  const show=async()=>{
    await p.locator('[data-tool="work-queue"]').first().click();
    await ready();
  };
  assert.deepEqual(reads,[]);assert.deepEqual(calls,[]);
  await show();
  assert.equal(reads.length,1);
  await q('[data-work-row]').first().waitFor();
  for(const [lang,width] of [['ar',320],['ckb',390],['en',1280],['en',375]]){
    await p.setViewportSize({width,height:844});
    await setSiteLanguage(p,lang);
    await p.waitForFunction(l=>document.querySelector('dialog[data-work="work-queue"]')?.lang===l,lang);
    await fit(lang+width);await shot(lang+width);
  }
  assert.equal(calls.length,1);
  assert.equal(await q('[data-work-row]').count(),10);
  assert.match(await q('[data-work-row="0"] [data-work-time="sourceAge"]').innerText(),/2 d 3 h/);
  assert.match(await q('[data-work-row="0"] [data-work-time="lastStep"]').innerText(),/15 min/);
  assert.match(await q('[data-work-late] [data-work-time="lateBy"]').innerText(),/1 h 12 min/);
  assert.match(await q('[data-work-row="2"] [data-work-time="timeLeft"]').innerText(),/27 min/);
  assert.equal(await q('[data-work-row="2"] [data-work-time="sourceAge"]').count(),0);
  assert.equal(await q('[data-work-row] bdi b').count(),0);
  assert(await q('.gw-task').evaluateAll(list=>list.every(e=>e.getBoundingClientRect().height>=44)));
  assert.equal(await q('[data-work-filter="recipients"] strong').innerText(),'12');
  for(const kind of ['shortage','overage']){
    await go('[data-work-filter="'+kind+'"]');
    assert.equal(calls.at(-1).filter,kind);
    assert.equal(await q('[data-work-row]').count(),1);
  }
  await go('[data-work-filter="active"]');
  const search=q('[data-find-form] input');
  const submit=async value=>{
    const old=await search.elementHandle();
    await search.fill(value);
    await search.press('Enter');
    await p.waitForFunction(el=>!el.isConnected,old);
    await ready();
  };
  const before=calls.length;
  await p.evaluate(()=>{
    const media={getUserMedia:async()=>{throw new DOMException('Camera disabled','NotAllowedError')}};
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:media});
  });
  await q('[data-find-scan]').click();
  await q('[data-find-message]').filter({hasText:'Camera unavailable'}).waitFor();
  assert(await q('[data-find-scan]').isEnabled());
  assert.equal(await q('.gc-lr-live').count(),0);
  await search.fill('GC-244');
  await search.press('Enter');
  assert.equal(calls.length,before);
  assert.equal(await q('[data-work-row]').first().isVisible(),false);
  assert.match(await q('[data-find-message]').innerText(),/barcode number/i);
  for(const invalid of ['STALE-READ','WRONG-SCOPE']){
    await submit(invalid);
    assert.equal(await q('[data-work-row]').count(),0);
    assert.match(await dialog.innerText(),/Unable to verify/);
    await go('[data-clear-lookup]');
  }
  await submit('MOVED-ITEM');
  await go('[data-work-row]');
  assert.match(await dialog.innerText(),/Could not confirm/);
  assert.equal(await q('[data-work-action],[data-view-line],[data-receive-line]').count(),0);
  await go('[data-work-back]');
  await go('[data-clear-lookup]');
  assert.equal(messages.length,0);
  await submit(lastLabel+'0');
  assert.match(await dialog.innerText(),/No matching task/);
  await submit('٤٩٠٠٠٠٠٠٠٠٠۰۷۱');
  assert.equal(calls.at(-1).tracking,lastLabel);
  assert.equal(await q('[data-work-row]').count(),1);
  await go('[data-work-row]');
  assert.equal(calls.at(-1).tracking,lastLabel);
  assert.equal(await q('[data-located]').getAttribute('data-unit'),'152');
  const beforeJump=calls.length;
  await q('[data-pending-units]').click();
  assert.equal(await q('[data-located]').count(),0);
  await q('[data-show-label]').click();
  assert.equal(await q('[data-pending-units]').getAttribute('aria-pressed'),'false');
  assert.equal(await q('tr:focus [data-located]').getAttribute('data-unit'),'152');
  assert(await q('[data-located]').evaluate(el=>{
    const a=el.getBoundingClientRect(),b=el.closest('.gb-body').getBoundingClientRect();
    return a.top>=Math.max(0,b.top)&&a.bottom<=Math.min(innerHeight,b.bottom);
  }));
  assert(await q('[data-gb-close]').evaluate(el=>el.getBoundingClientRect().top>=el.closest('dialog').getBoundingClientRect().top));
  assert.equal(calls.length,beforeJump);
  assert.match(await q('[data-tally]').innerText(),/0 \/ 153/);
  assert.equal(await q('[data-work-action] input:checked').count(),0);
  assert.equal(await p.evaluate(value=>[location.href,JSON.stringify(localStorage),JSON.stringify(sessionStorage)].some(v=>v.includes(value)),lastLabel),false);
  await go('[data-work-back]');
  assert.equal(await search.inputValue(),lastLabel);
  await go('[data-clear-lookup]');
  console.log('✓ Quick filters, exact regional digits, stale results, page focus and read-only keyboard searches');
  for(const n of [8,9]){
    await go('[data-work-row="'+n+'"]');
    assert((await dialog.innerText()).includes('99 / 100'));
    assert.equal(await q('[data-view-line]').count(),1);
    assert.equal(await q('[data-work-action="propose"]').count(),0);
    await fit('carton review');
    await go('[data-work-back]');
  }
  assert.equal(await q('td bdi b').count(),0);
  await q('[data-queue-branch]').selectOption('china');
  await ready();
  assert.equal(await q('[data-work-row]').count(),0);
  await q('[data-queue-branch]').selectOption('all');
  await ready();
  await q('[data-queue-filter]').selectOption('recipients');await ready();
  assert.equal(await q('[data-work-row]').count(),2);
  await go('[data-work-row="0"]');
  await fit('name-only detail');await shot('detail');
  assert.equal(await q('#injection, bdi em').count(),0);
  console.log('✓ Review screens open on demand. Scoped filters, empty lists, escaping, languages and phone widths');
  const n=calls.length;
  await p.evaluate(label=>{
    const view=document.createElement('canvas'),ctx=view.getContext('2d');
    view.width=1100;view.height=730;
    const bar=document.createElement('canvas');
    window.drawTrial=code=>{
      JsBarcode(bar,code,{format:'CODE128',width:3,height:185,displayValue:false,margin:20});
      ctx.fillStyle='white';ctx.fillRect(0,0,view.width,view.height);
      ctx.drawImage(bar,(view.width-bar.width)/2,238);
    };
    window.drawTrial(label);
    const media={getUserMedia:async()=>{
      const stream=view.captureStream(12),track=window.compareTrack=stream.getVideoTracks()[0];
      let tick=0;
      const interval=setInterval(()=>{
        if(track.readyState==='ended')return clearInterval(interval);
        ctx.fillStyle=++tick%2?'#aaa':'#bbb';ctx.fillRect(0,0,3,3);
      },70);
      return stream;
    }};
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:media});
  },label);
  await q('[data-compare]').click();
  await dialog.locator('.gc-lr-live-status').filter({hasText:'On this line'}).waitFor();
  assert.match(await q('[data-comparison]').innerText(),new RegExp(label));
  assert.equal(await q('.gc-lr-live-count').textContent(),'1 / 153');
  await shot('comparing');
  await p.evaluate(()=>window.drawTrial('GCN-7F3A09C2-C004'));
  await dialog.locator('.gc-lr-live-status').filter({hasText:'Not on this line'}).waitFor();
  await p.evaluate(code=>window.drawTrial(code),label);
  await dialog.locator('.gc-lr-live-status').filter({hasText:'On this line'}).waitFor();
  assert.equal(await q('[data-unit]').filter({hasText:'Compared'}).count(),1);
  assert.equal(await q('.gc-lr-live-count').textContent(),'1 / 153');
  await p.evaluate(()=>window.drawTrial('49000000000071'));
  await dialog.locator('.gc-lr-live-status').filter({hasText:'49000000000071'}).waitFor();
  assert.equal(await q('[data-unit]').count(),20);
  assert.equal(await q('.gc-lr-live-count').textContent(),'2 / 153');
  await q('.gc-lr-done').click();
  await p.waitForFunction(()=>window.compareTrack.readyState==='ended');
  assert.match(await q('[data-unit="152"]').textContent(),/Compared/);
  assert.equal(await q('[data-unit]').count(),13);
  assert.equal(n,calls.length,'local comparison cannot send a scan or create a case');
  await q('[data-pending-units]').click();
  assert.equal(await q('[data-unit="0"],[data-unit="152"]').count(),0);
  const compare=q('[data-match-form] input');
  for(const code of ['PREVIEW-7000','preview-7000','OTHER-999']){
    await compare.fill(code);
    await compare.press('Enter');
  }
  assert.match(await q('[data-comparison]').innerText(),/Not on this line/);
  assert.match(await q('[data-tally]').innerText(),/3 \/ 153/);
  assert.equal(await q('[data-unit="1"]').count(),0);
  assert.equal(calls.length,n);
  await q('[data-pending-units]').click();
  await q('[data-unit-step="1"]').first().click();
  await compare.fill(lastLabel);await compare.press('Enter');
  assert.equal(await q('[data-unit="152"]').count(),1);
  assert.equal(hits.length,0);
  assert.equal(await q('[data-work-action] input:checked').count(),0);
  console.log('✓ Local barcode evidence compares the right and wrong sticker without writing or closing the case');
  const assign=q('[data-work-action="assign"]');
  await assign.locator('[name=responsible]').selectOption(owner.id);
  const day=new Date(Date.now()+86400000).toISOString().slice(0,10);
  await assign.locator('[name=deadline]').fill(day+'T14:30');
  await assign.locator('[name=note]').fill('Checking labels');
  await q('[data-unit-step="-1"]').click();
  assert.equal(await q('[data-unit]').count(),20);
  await q('[data-unit-step="1"]').click();
  assert.match(await q('[data-unit="152"]').textContent(),/Compared/);
  assert.equal(n,calls.length,'unit pagination is local');
  assert.equal(await assign.locator('[name=note]').inputValue(),'Checking labels');
  console.log('✓ The last of 153 barcodes is checked locally and only 20 rows are drawn. A repeated code counts once');
  await setSiteLanguage(p,'ar');
  assert.equal(await assign.locator('[name=note]').inputValue(),'Checking labels');
  await fit('Arabic detail');await shot('detail-ar');
  await setSiteLanguage(p,'en');
  assert.equal(messages.length,0);
  const commit=async action=>{
    const form=q('[data-work-action="'+action+'"]');
    const prev=await form.elementHandle();
    await form.locator('button[type=submit]').click();
    await p.waitForFunction(f=>!f.isConnected,prev);
    await ready();
    assert.equal(messages.at(-1).action,action);
  };
  await commit('assign');
  assert.equal(messages[0].deadline,day+'T11:30:00.000Z');
  assert.equal(messages[0].responsible,owner.id);
  assert.equal(messages[0].version,rows[0].version);
  assert.equal(messages[0].revision,0);
  console.log('✓ Switching language retains a draft. Assignment sends one request with an Erbil deadline');
  await q('[name=document_ref]').fill('DOC-201');
  await q('[data-work-action=propose] [name=note]').fill('Inspected separate receipt');
  await q('[data-work-action=propose] button[type=submit]').click();
  assert.equal(messages.length,1);
  await q('[data-work-action=propose] [name=confirmed]').check();
  await commit('propose');
  assert.equal(messages[1].confirmed,true);
  assert.equal(messages[1].revision,1);
  assert.equal(await q('[data-work-action=approve]').count(),0);
  assert.match(await dialog.innerText(),/Another admin/);
  await go('[data-work-back]');
  assert.equal(await q('[data-queue-filter]').inputValue(),'recipients');
  await q('[data-queue-filter]').selectOption('active');await ready();
  await go('[data-work-row="7"]');
  await q('[data-work-action=approve] [name=note]').fill('Verified against the original document');
  await q('[data-work-action=approve] [name=confirmed]').check();
  await commit('approve');
  await q('details summary').first().click();
  await q('[data-work-action=reopen] [name=note]').fill('A revised receipt arrived');
  await q('[data-work-action=reopen] [name=confirmed]').check();
  await commit('reopen');
  assert.equal(new Set(messages.map(x=>x.request_id)).size,4);
  await go('[data-work-back]');
  await go('[data-history]');assert.equal(await q('#injection').count(),0);
  await go('[data-work-back]');
  await go('[data-work-row="2"]');
  assert.equal(await q('[data-source]').count(),1);
  assert.equal(await q('[data-work-action=propose]').count(),0);
  await go('[data-work-back]');
  await p.evaluate(code=>window.drawTrial(code),label);
  const seenBefore=calls.length;
  await q('[data-find-scan]').click();
  await q('[data-clear-lookup]').waitFor();
  await p.waitForFunction(()=>window.compareTrack.readyState==='ended');
  assert.equal(calls.length,seenBefore+1);
  assert.deepEqual(calls.at(-1),{action:'list',filter:'active',branch:'all',load_id:null,page:0,tracking:label});
  assert.equal(await q('[data-work-row]').count(),2);
  await shot('lookup');
  await q('[data-queue-branch]').selectOption('hawler');
  await ready();
  assert.equal(calls.at(-1).tracking,label);
  assert.equal(await q('[data-work-row]').count(),1);
  assert.equal(await q('.gc-lr-live').count(),0);
  assert.equal(messages.length,4);
  console.log('✓ The camera finds both tasks with one read, releases the track and respects the branch');
  await q('[data-gb-close]').click();
  assert.equal(hits.length,0);
  const load='7a1f0000-0000-4000-8000-000000000053'; // cargoLoadsMock returns load 53
  await openLoad(p,load);
  await p.locator('[data-work-load] > .ws-more-tools').click(); // one of the tools under "More" on a phone
  await p.locator('[data-work-load] [data-tool="work-queue"]').click();
  await ready();
  assert.equal(calls.at(-1).load_id,load);
  await submit('not-here');
  assert.equal(calls.at(-1).load_id,load);
  await go('[data-clear-lookup]');
  await go('[data-all-loads]');
  assert.equal(calls.at(-1).load_id,null);
  await p.evaluate(()=>{window.gcStaffIdentity=null;window.dispatchEvent(new Event('gc:staff-verified'))});
  await dialog.waitFor({state:'detached'});
  assert.deepEqual(errors,[]);
  console.log('✓ Opening from a load filters to that load. Loss of staff identity closes the review');
  const driver=await staffPage(browser,{tab:'overview',overrides:{'fn:staff-auth-verify':{authorized:true,staff:{...owner,role:'driver'}},'rest:rpc/gc_work_queue':reply}});
  const count=calls.length;
  assert.equal(await driver.page.evaluate(()=>{window.GCTools.open('work-queue');return document.querySelectorAll('[data-tool="work-queue"],dialog[data-work="work-queue"]').length}),0);
  assert.equal(calls.length,count);
  const finance=await staffPage(browser,{tab:'alerts',overrides:{'fn:staff-auth-verify':{authorized:true,staff:{...owner,role:'finance'}},'rest:rpc/gc_work_queue':reply}});
  await finance.page.locator('[data-tool="work-queue"]').first().click();
  await finance.page.locator('dialog[data-work="work-queue"] [data-queue-branch]').waitFor();
  assert.equal(await finance.page.locator('[data-find-form],[data-find-scan]').count(),0);
  await finance.context.close();
  assert.deepEqual(driver.errors,[]);
  console.log('✓ Drivers have no work register entry point');
  console.log('✓ Reference and confirmation required. Independent review, re-opening and history keep source data unchanged');
} finally {await browser.close()}
