// The review register is isolated from production, including all writes.
// Test the UI and actual scanner integration with synthetic identities.
import assert from 'node:assert/strict';
import { launchStaffBrowser, setSiteLanguage, staffPage } from './harness/staff-page.mjs';
import { staffProfile } from './harness/mock-supabase.mjs';

const browser=await launchStaffBrowser();
const owner=staffProfile(), id=i=>'50000000-0000-4000-8000-'+String(i).padStart(12,'0');
const messages=[], reads=[], calls=[], hits=[];
const label='GCN-7F3A09C2-C003';
const prior={revision:1,action:'assign',author:'Fixture staff',owner_name:'Fixture staff',deadline:'2026-06-02T15:00:00Z',
  note:'<b id="injection">Plain text</b>',recorded_at:'2026-06-02T11:00:00Z'};
const user={name:'Fixture staff',id:owner.id};
const rows=['recipient','mismatch','cost','cash','inventory','stock','delay','proof','shortage','overage'].map((kind,i)=>({
  kind,subject:id(i),revision:0,version:'v'+i,label:'<b>LOAD</b> '+i,scope:i===3?'unassigned':i<3?'dubai':'hawler',
  facts:{expected:100,actual:99,gc:'GC-340',stickers:4,carriers:2,quantity:true,price:true,day:'2026-06-02',amount:11500,currency:'IQD',
    missing:1,extra:3,started:'2026-06-02T10:00:00Z',receiver:true,since:'2026-06-02T10:00:00Z'},
  state:i===7?'pending':'new',responsible:i===7?id(31):null,owner_name:i===7?'Other staff':null,
}));
const trialUnits=[{tracking_number:label,kind:'sticker'},
  ...Array.from({length:151},(_,i)=>({tracking_number:'PREVIEW-'+(i+7000),kind:'sticker'})),
  {tracking_number:'49000000000071',kind:'carrier'}];
const reply=(_,req)=>{
  const p=req.postDataJSON().p_request;
  calls.push(p);
  if(p.action==='list'){
    const items=p.branch==='china'?[]:p.filter==='recipients'?rows.slice(0,2):rows;
    return {checked_at:new Date().toISOString(),page:p.page,counts:{active:items.length,mine:0,late:0,unassigned:Math.max(0,items.length-1)},rows:items,total:items.length};
  }
  if(p.action==='history')return {page:p.page,events:[{...prior,kind:'recipient',subject:id(1),scope:'dubai'}]};
  const row=rows.find(x=>x.subject===p.subject);
  if(!row)return {};
  if(p.action==='detail')return {
    row,manage:true,mine:row.responsible===owner.id,can_review:row.responsible!==owner.id,can_reopen:true,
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
try {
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
  assert.equal(await q('[data-work-action=propose]').count(),0);
  await q('[data-gb-close]').click();
  assert.equal(hits.length,0);
  const load='7a1f0000-0000-4000-8000-000000000053'; // cargoLoadsMock returns load 53
  // Wait for the loaded controls below, without holding a pending Promise
  // across Chromium's execution context while a lazy module loads.
  await p.evaluate(id=>{ void window.gcCargoKit.openLoad(id); },load);
  await p.locator('[data-work-load] [data-tool="work-queue"]').click();
  await ready();
  assert.equal(calls.at(-1).load_id,load);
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
  assert.deepEqual(driver.errors,[]);
  console.log('✓ Drivers have no work register entry point');
  console.log('✓ Reference and confirmation required. Independent review, re-opening and history keep source data unchanged');
} finally {await browser.close()}
