// Staff bundle + a synthetic Erbil dock. No camera device or live data.
import assert from 'node:assert/strict';
import {launchStaffBrowser, setSiteLanguage, staffPage} from './harness/staff-page.mjs';
import {cargoLoadsMock} from './harness/mock-supabase.mjs';

const browser = await launchStaffBrowser();
const load = {id:'7a1f0000-0000-4000-8000-000000000053',load_code:'53',origin:'dubai',status:'arrived'};
const A = '7a1f0000-0000-4000-8001-000000000001', B = '7a1f0000-0000-4000-8001-000000000002';
const at = '2027-01-01T09:26:00Z', outer = 'GC-902-123456789ABC-C001';
const code = n=>'JTE300590'+String(n).padStart(6,'0');
const selected = code(19), missing = code(12), last = code(20), second = code(41), inner = code(42);
const large = code(1001), photo = code(1099), unknown = code(9999), unsent = code(43);
const seen = new Set(), writes = [], reads = [], requests = [];
let lostResponse, fault, delayed, release, waiting, changed = false, allow = true, unlabelled = 0;
function owner(track) {
  if (track === unknown) return null;
  const two = [second,inner,outer].includes(track), name = track === large;
  return {booked:track!==photo, origin:'dubai',load_code:load.load_code,item_type:'SHEIN',
    gc_code:name?null:two?'GC-902':'GC-901',customer_label:name?'Shop <b>Uno</b>':two?'هانا · نموونە':'ئاوات · نموونە'};
}
function report({tracking,skip=0,find=''}) {
  const x = owner(tracking), many = tracking === large, two = x.gc_code === 'GC-902';
  const numbers = many ? Array.from({length:1000},(_,i)=>'500700000'+String(i+1).padStart(5,'0'))
    : two ? [inner] : tracking === unsent ? [unsent] : [missing,last];
  const left = numbers.filter((v,i)=>!seen.has(v) && !(many && changed && !i));
  const rows = left.map(v=>({code:v,kind:'carrier',outer_code:v===inner?outer:null,item_type:v===missing?'Shoes':'SHEIN'}))
    .filter(r=>r.code.includes(find)||r.outer_code?.includes(find));
  const total = many?1001:two?2:tracking===unsent?1:20;
  return {...x,tracking,load_id:load.id,item_id:two?B:A,checked_at:at,received_at:left.includes(tracking)?null:at,
    outer_code:[inner,outer].includes(tracking)?outer:null,kind:tracking===outer?'packed':'carrier',scope:many?'line':'customer',status:tracking===unsent?'receiving':load.status,
    total,scanned:total-left.length,missing:left.length,unknown:0,unlabelled,find,skip,matches:rows.length,rows:rows.slice(skip,skip+25)};
}
function receipt(tracking) {
  const first_scan = !seen.has(tracking);
  if (tracking===outer) seen.add(inner);
  seen.add(tracking);
  const x = owner(tracking), item = {...x,id:x.gc_code==='GC-902'?B:A};
  const cartons = {in_erbil:1,expected:1,missing:0,registered:1,complete:true,not_scanned:[]};
  return {ok:true,tracking_review:true,receipt_batch:6,load,item,cartons,
    scan:{tracking_number:tracking,kind:tracking===outer?'packed':'carrier',first_scan,scanned_at:at},
    load_cartons:{in_erbil:22,expected:24,missing:2,lines:3,lines_complete:1,receipt_status:'partial'}};
}
const overrides={'fn:cargo-loads':(url,req)=>{
  const out=cargoLoadsMock(url,req);
  if(out.can)out.can={...out.can,erbil:allow};
  return out;
}};
async function remote(route) {
  const req=route.request();
  if(req.method()!=='POST'||!req.headers()['content-type']?.includes('json'))return route.fallback();
  const {action,data}=req.postDataJSON(), {tracking}=data;
  const send=(json,status=200)=>route.fulfill({status,json,headers:{'access-control-allow-origin':'*'}});
  requests.push({action,data});
  if(action==='erbil_owner') {
    const x=owner(tracking);
    return send({ok:true,tracking,owner:x,progress:x?.booked?report(data):undefined});
  }
  if(action==='erbil_tracking') {
    reads.push(data);
    const progress=report(data);
    if(delayed===tracking) {
      delayed=null;
      await new Promise(resolve=>{release=resolve;waiting();});
    }
    if(fault==='customer')progress.gc_code='GC-9901';
    if(fault==='load')progress.load_id=A;
    if(fault==='count')progress.missing++;
    if(fault==='lost')return send({error:'Temporary interruption'},503);
    return send({ok:true,progress});
  }
  if(action==='erbil_scan'){
    writes.push(data);
    if(tracking===inner)return send({error:'Scan the outer carton label.',code:'outer_required',outer_code:outer},409);
    if(tracking===unsent)return send({error:'This load has not left the origin yet.',code:'load_not_shipped'},409);
    if([photo,unknown].includes(tracking))return send({error:'This code is not registered on any load.',code:'parcel_not_found'},404);
    if (lostResponse===tracking) {
      receipt(tracking);
      lostResponse=null;
      return send({error:'An uncertain receipt'},503);
    }
    return send(receipt(tracking));
  }
  if(action==='erbil_scan_batch'){
    writes.push(...data.codes.map(tracking=>({tracking,load_id:data.load_id})));
    return send({ok:true,results:data.codes.map(code=>({code,receipt:receipt(code)}))});
  }
  if(action==='receipt_manifest') {
    const row={item_id:B,version:'8'.repeat(64),item_type:'Bags',gc_code:'GC-903',customer_label:'Test 3',scannable:true,
      kind:'carrier',tracking:code(50),members:1,registered:1,scanned:0,expected:1};
    return send({ok:true,board:{...data,expected:24,registered:24,scanned:23,unknown:0,issues:0,unlabelled:0,
      load_id:load.id,load_code:load.load_code,units:{carriers:24,cartons:0,inside:0,stickers:0},total:1,rows:[row]}});
  }
  return route.fallback();
}
try {
  const {page:p,errors}=await staffPage(browser,{tab:'overview',overrides,width:390});
  p.setDefaultTimeout(12000);
  await p.route('**/functions/v1/cargo-loads**',remote);
  const q=s=>p.locator('#glModal').locator(s);
  const board=p.locator('.ws-board [data-ws-erbil]');
  const close=()=>q('.modal-head [data-close]').first().click();
  const start=async()=>{await p.locator('#view [data-start-erbil]').click();await q('[data-track-receive]').waitFor();};
  const shot=async name=>{
    const overflow=await p.evaluate(()=>[...document.querySelectorAll('.gl-modal,.gct-report,.gct-start,.gct-labels,.gct-entry,.ws-dubai,.gco-result,.gct-totals,.gco-cust-row,.gco-scan-row')]
      .filter(el=>el.offsetWidth&&el.scrollWidth>el.clientWidth+2).map(el=>[el.className,el.scrollWidth-el.clientWidth]));
    assert.deepEqual(overflow,[],name);
    if(process.env.TEST_ARTIFACTS)await p.screenshot({path:process.env.TEST_ARTIFACTS+'/'+process.env.GC_BROWSER_ENGINE+'-'+name+'.png'});
  };
  const scan=async (v,id='#gcoScanCode')=>{const input=q(id);await input.fill(v);await input.press('Enter');};
  const find=v=>scan(v,'#gcoOwnerCode');
  const panel=q('[data-erbil-remaining]');
  async function totals(total,scanned,missing){
    await panel.locator('[data-track-total]').waitFor();
    for(const [key,n] of Object.entries({total,scanned,missing}))
      assert.equal(Number((await panel.locator('[data-track-'+key+'] strong').innerText()).replace(/,/g,'')),n,key);
    assert.equal(await panel.locator('[data-track-row]').count(),Math.min(25,missing));
  }
  await board.waitFor();
  await shot('erbil-board');
  await board.click();
  await q('[data-track-receive]').waitFor();
  assert.equal(await q('input[type=file],select').count(),0);
  assert.equal(writes.length,0);
  await shot('erbil-entry');
  for(const v of ['GC-901','GCBIN:1234','M1234567890001',outer,selected+second,'AWB:'+selected+'|tracking:'+second]) {
    await scan(v);await q('[data-result] .warn').waitFor();
    assert.equal(await panel.count(),0);
  }
  assert.equal(writes.length,0);
  await scan('https://example.invalid/p?tracking='+selected+'&gc=GC-123');
  await totals(20,18,2);
  assert.deepEqual(writes,[{tracking:selected,load_id:null}]);
  assert.deepEqual(reads[0],{tracking:selected,load_id:load.id,item_id:A,skip:0,find:''});
  await scan(last.replace(/\d/g,d=>String.fromCharCode(1632+Number(d))));
  await totals(20,19,1);
  assert.match(await q('[data-result]').innerText(),/GC-901/);
  assert.ok((await panel.innerText()).includes(missing));
  assert.ok((await panel.innerText()).includes('Shoes'));
  assert.equal(await q('[data-track-complete]').count(),0,'one line complete is not the entire customer');
  await shot('erbil-missing');
  await scan(last);
  await totals(20,19,1);
  assert.equal(writes.length,2,'local duplicate only refreshes');
  await q('[data-result] .warn').waitFor();
  console.log('✓ Tracking alone resolves an owner, one outstanding label across item types and no duplicate receipt.');

  for(const bad of ['customer','load','count','lost']){
    fault=bad;
    await panel.locator('[data-track-refresh]').click();
    await panel.locator('[role=alert]').waitFor();
    assert.equal(await panel.locator('[data-track-row],[data-track-complete]').count(),0);
    assert.ok(!(await panel.innerText()).includes('GC-9901'));
    assert.ok((await q('[data-result]').innerText()).includes(last));
    fault=null;
    await panel.locator('[data-track-refresh]').click();
    await totals(20,19,1);
  }
  assert.equal(writes.length,2,'retrying reads does not replay a receipt');
  const pause=async ()=>{
    delayed=last;
    const began=new Promise(resolve=>{waiting=resolve;});
    await panel.locator('[data-track-refresh]').click();
    await began;
  };
  await pause();
  await scan(second);
  await totals(2,1,1);
  release();
  await p.waitForTimeout(120);
  assert.match(await q('[data-result]').innerText(),/GC-902/);
  assert.ok(!(await panel.innerText()).includes(missing));
  await q('[data-track-show]').last().click();
  await totals(20,19,1);
  assert.equal(writes.length,3);
  await pause();
  await scan('GC-901');
  release();
  await q('[data-result] .warn').waitFor();
  assert.equal(await panel.count(),0);
  assert.doesNotMatch(await q('[data-result]').innerText(),/GC-90[12]/);
  await scan(unknown);
  await q('[data-result] .bad').waitFor();
  await p.waitForFunction(()=>!document.querySelector('[data-owner-only]')?.disabled);
  assert.equal(await panel.count(),0);
  await scan(inner);
  await totals(2,1,1);
  assert.ok((await panel.innerText()).includes(outer));
  assert.match(await q('[data-result]').innerText(),/GC-902/);
  assert.ok(!seen.has(inner));
  await shot('erbil-sealed');
  await scan(unsent);
  await totals(1,0,1);
  assert.equal(await panel.locator('.gct-alert').count(),1);
  await scan(photo);
  await q('[data-result] .gco-who').waitFor();
  assert.equal(await panel.count(),0);
  assert.ok(!seen.has(photo)&&!seen.has(unsent));
  console.log('✓ Late replies, unknown codes, inner labels, unshipped loads and photo-only records do not give false receipts.');
  const before=writes.length;
  await q('[data-owner-only]').click();
  await find(large);
  await totals(1001,1,1000);
  assert.equal(await q('[data-owner-result] .gco-who bdi b').count(),0);
  assert.match(await q('[data-owner-result]').innerText(),/<b>Uno/);
  assert.ok((await panel.innerText()).includes('تەنها'));
  await panel.locator('[data-track-next]').click();
  await panel.locator('[data-track-row]').first().filter({hasText:'50070000000026'}).waitFor();
  assert.equal(reads.at(-1).skip,25);
  assert.equal(await panel.locator('[data-track-row]').count(),25);
  await scan('١٠٠٠','[data-track-search] input');
  await panel.locator('[data-track-clear]').waitFor();
  assert.equal(reads.at(-1).find,'1000');
  assert.equal(await panel.locator('[data-track-row]').count(),1);
  assert.ok((await panel.innerText()).includes('50070000001000'));
  await scan('NO-MATCH','[data-track-search] input');
  await panel.locator('[data-track-clear]').waitFor();
  assert.equal(await panel.locator('[data-track-row],[data-track-complete]').count(),0);
  await panel.locator('[data-track-clear]').click();
  await totals(1001,1,1000);
  changed=true;
  await panel.locator('[data-track-next]').click();
  await totals(1001,2,999);
  assert.equal(reads.at(-1).skip,0);
  await q('[data-photo-back]').click();
  assert.equal(writes.length,before);
  await scan(missing);
  await totals(20,20,0);
  await panel.locator('[data-track-complete]').waitFor();
  await shot('erbil-complete');
  unlabelled=1;
  await panel.locator('[data-track-refresh]').click();
  await panel.locator('[data-track-incomplete]').waitFor();
  assert.equal(await panel.locator('[data-track-complete]').count(),0);
  unlabelled=0;
  await panel.locator('[data-track-manifest]').click();
  await q('[data-rx-row]').filter({hasText:'GC-903'}).waitFor();
  assert.ok((await q('[data-rx-row]').innerText()).includes(code(50)));
  assert.equal(requests.at(-1).data.tab,'missing');
  assert.equal(requests.at(-1).data.load_id,load.id);
  assert.equal(writes.length,before+1);
  await close();
  console.log('✓ All 1,000 outstanding labels searchable, pagination handles new arrivals, and an untouched customer stays on the whole-load list.');
  for(const [lang,width] of [['en',1280],['ar',375],['ckb',320],['ckb',430]]) {
    await p.setViewportSize({width,height:844});
    await setSiteLanguage(p,lang);
    const theme=lang==='ar'?'light':'dark';
    await p.evaluate(t=>{
      if(document.documentElement.dataset.gcTheme!==t)document.querySelector('button[data-staff-theme]').click();
    },theme);
    await p.waitForFunction(t=>document.documentElement.dataset.gcTheme===t,theme);
    await p.locator('#view [data-op=erbilOwner]').first().click();
    await find(second);
    await totals(2,1,1);
    assert.match(await panel.innerText(),lang==='en'?/Remaining/:lang==='ar'?/متبقي/:/ماوە/);
    await shot('erbil-lookup-'+lang+width);
    await close();
  }
  assert.equal(writes.length,before+1);
  await p.setViewportSize({width:390,height:844});
  await p.evaluate(()=>{
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
      canvas.width=1280;canvas.height=720;
      window.erbilLabels=(...numbers)=>{
        ctx.fillStyle='#fff';ctx.fillRect(0,0,1280,720);
        numbers.forEach((n,i)=>{
          const label=document.createElement('canvas');
          JsBarcode(label,n,{format:'CODE128',width:3,height:150,fontSize:32,margin:25});
          ctx.drawImage(label,Math.round((1280-label.width)/2),numbers.length===1?230:50+330*i);
        });
      };
      window.erbilLabels();
      const stream=canvas.captureStream(15), track=stream.getVideoTracks()[0];
      window.erbilTrack=track;
      let pulse=0;
      const timer=setInterval(()=>{
        if(track.readyState==='ended'){clearInterval(timer);return;}
        ctx.fillStyle=++pulse%2?'#ddd':'#aaa';ctx.fillRect(0,0,10,10);
      },70);
      return stream;
    }}});
  });
  await start();
  const atCamera=writes.length;
  await q('[data-live]').click();
  await p.locator('.gc-lr-live video').waitFor();
  await p.evaluate(ns=>window.erbilLabels(...ns),[selected,second]);
  await p.locator('.gc-lr-live-status.warn').waitFor({timeout:14000});
  assert.equal(writes.length,atCamera);
  await p.evaluate(n=>window.erbilLabels(n),second);
  const status=p.locator('.gc-lr-live-status');
  await status.filter({hasText:'GC-902'}).filter({hasText:inner}).waitFor({timeout:14500});
  await p.waitForTimeout(1150);
  assert.deepEqual(writes.slice(atCamera),[{tracking:second,load_id:null}]);
  await p.evaluate(n=>window.erbilLabels(n),last);
  await status.filter({hasText:'GC-901'}).filter({hasText:last}).waitFor({timeout:14500});
  assert.doesNotMatch(await status.textContent(),/GC-902/);
  await p.locator('.gc-lr-live .gc-lr-done').click();
  await p.waitForFunction(()=>window.erbilTrack.readyState==='ended');
  await totals(20,20,0);
  assert.equal(writes.length,atCamera+2);
  assert.deepEqual(requests.filter(r=>!['erbil_owner','erbil_tracking','erbil_scan','receipt_manifest'].includes(r.action)),[]);
  await pause();
  await close();
  release();
  await start();
  assert.equal(await panel.count(),0);
  await close();
  await start();
  const beforeBox=writes.length;
  await scan(outer);
  await q('[data-result] .warn').waitFor();
  assert.equal(writes.length,beforeBox,'an unrequested internal sticker is not a waybill');
  await scan(inner);
  await totals(2,1,1);
  assert.ok(!seen.has(inner)&&!seen.has(outer));
  await scan(outer);
  await totals(2,2,0);
  assert.equal(await q('[data-queue] .gco-refused').count(),0);
  assert.deepEqual(writes.slice(beforeBox).map(x=>x.tracking),[inner,outer]);
  await close();
  await start();
  const lost=code(66), n=writes.length;
  lostResponse=lost;
  await scan(lost);
  await q('[data-retry]').waitFor();
  assert.equal(await panel.count(),0,'an uncertain acknowledgement is not progress');
  await q('[data-retry]').click();
  await totals(20,20,0);
  await q('[data-result] .warn').waitFor();
  assert.equal(writes.length,n+2);
  assert.deepEqual(writes[n],writes[n+1]);
  await close();
  console.log('✓ Exact outer sticker required, and an uncertain acknowledgement retries as an idempotent duplicate.');
  allow=false;
  await p.goto('/staff-os-v5.html?tab=overview');
  await p.locator('[data-ws-dubai]').waitFor();
  assert.equal(await board.count(),0);
  await p.evaluate(()=>{void window.gcStaffLoadTab('loads-erbil');});
  await p.locator('#view [data-eb]').first().waitFor();
  assert.equal(await p.locator('#view [data-start-erbil],#view [data-op=erbilOwner]').count(),0);
  assert.deepEqual(errors,[]);
  console.log('✓ Real Code 128 frames in a synthetic stream, no saved images, permission checks and 320–1280 px in three languages.');
} finally { release?.(); await browser.close(); }
