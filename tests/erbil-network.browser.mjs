// Exercise the built staff scanner with a delayed, isolated Edge endpoint.
import assert from 'node:assert/strict';
import { launchStaffBrowser, setSiteLanguage, staffPage } from './harness/staff-page.mjs';

const browser = await launchStaffBrowser();
const selected = {id:'7a1f0000-0000-4000-8000-000000000053',load_code:'53'};
const other = {id:'7a1f0000-0000-4000-8000-000000000054',load_code:'54'};
const parcel = '1d37dd84-7625-47b5-8428-69bb7f1533d9';
const line = {item_id:'9a3db830-f263-472a-8560-296a86fe37d4',version:'a'.repeat(64),gc_code:'GC-340',item_type:'Goods'};
const requests = [], saved = new Set();
let mode = 'slow';
const stamp = code => {
  const first_scan = !saved.has(code);
  saved.add(code);
  const n = saved.size;
  return {
    scan:{tracking_number:code,first_scan,kind:'carrier',scanned_at:'2026-12-20T12:10:00Z'},
    item:{id:line.item_id,gc_code:line.gc_code,item_type:line.item_type},load:selected,
    cartons:{expected:50,in_erbil:n,missing:50-n,complete:false},
    load_cartons:{expected:50,in_erbil:n,missing:50-n,lines:1,lines_complete:0,receipt_status:'partial'}
  };
};
const mismatch = code => ({error:'This carton belongs to another load.',code:'load_confirmation_required',
  tracking_number:code,parcel_id:parcel,expected_load:selected,actual_load:other});
try {
  const {page,context,errors} = await staffPage(browser,{tab:'loads',width:375});
  page.setDefaultTimeout(14000);
  await page.route('**/functions/v1/cargo-loads**',async route=>{
    const req=route.request();
    if (req.method()!=='POST' || !req.headers()['content-type']?.includes('application/json')) return route.fallback();
    const {action,data}=req.postDataJSON();
    if (!action.startsWith('erbil_scan')) return route.fallback();
    requests.push({action,data});
    const respond=(status,json)=>route.fulfill({status,json,headers:{'access-control-allow-origin':'*'}});
    await new Promise(resolve=>setTimeout(resolve,mode==='slow'?450:90));
    if (action!=='erbil_scan_batch') {
      if (data.tracking==='OTHER-ONE') {
        if (!data.confirmed_load_id) return respond(409,mismatch(data.tracking));
        assert.deepEqual(data,{tracking:'OTHER-ONE',load_id:selected.id,confirmed_load_id:other.id,confirmed_parcel_id:parcel});
        return respond(200,{ok:true,...stamp(data.tracking),load:other,other_load:true,confirmed_other_load:true});
      }
      return respond(200,{ok:true,...stamp(data.tracking),receipt_batch:6});
    }
    assert.ok(data.codes.length>=2 && data.codes.length<=6);
    assert.ok(!('confirmed_load_id' in data) && !('confirmed_parcel_id' in data));
    const results=[];
    for (const code of data.codes) {
      if (code==='OTHER-ONE') {results.push({code,status:409,error:mismatch(code)});break;}
      if (code==='OTHER-LINE') {
        results.push({code,status:409,error:{code:'wrong_receipt_line',error:'Not on the selected receipt line.'}});break;
      }
      results.push({code,receipt:stamp(code)});
      if (mode==='partial') {mode='fast';break;}
    }
    if (mode==='lost') {mode='fast';return respond(503,{error:'Temporary failure'});}
    if (mode==='reversed') {mode='fast';results.reverse();}
    if (mode==='operator') {
      await page.evaluate(()=>{ window.originalUser=window.gcStaffIdentity;window.gcStaffIdentity={id:'other'}; });
      mode='fast';
    }
    return respond(200,{ok:true,results});
  });
  const open=async (strict=false)=>{
    await page.locator('[data-receive]').first().waitFor();
    await page.evaluate(([load,scope])=>window.gcCargoOps.erbilScan(load,scope),[selected,strict?line:null]);
    await page.locator('#gcoScanCode').waitFor();
  };
  const close=()=>page.locator('#glModal [data-close]').first().click();
  const burst=codes=>page.evaluate(codes=>{
    const input=document.querySelector('#gcoScanCode');
    for (const code of codes) { input.value=code;input.form.requestSubmit(); }
  },codes);
  const settled=()=>page.waitForFunction(()=>document.querySelector('[data-queue]')?.hidden);
  const list=()=>requests.flatMap(({data})=>data.codes||[data.tracking]);
  const pending=page.locator('[data-op=pending]').first();
  const dialog=page.locator('.gc-lr-review[data-reason=load]');
  const shot=async name=>{
    if (process.env.GC_RECEIPT_SHOTS) await page.screenshot({path:process.env.GC_RECEIPT_SHOTS+'/'+name+'.png'});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth &&
      [...document.querySelectorAll('#glModal .modal-body, #glModal .gco-scan')].every(el=>el.scrollWidth<=el.clientWidth+1)));
  };

  await open();
  const labels=Array.from({length:19},(_,i)=>'JTE300000000'+(100+i));
  const start=Date.now();
  await burst([...labels,labels[0],labels[10]]);
  assert.equal(await page.locator('[data-log] li').count(),0,'pending is not received');
  await settled();
  assert.deepEqual(list(),labels);
  assert.deepEqual(requests.map(r=>r.data.codes?.length||1),[1,6,6,6]);
  assert.equal(await page.locator('[data-log] li').count(),19);
  assert.equal(saved.size,19);
  console.log('19 receipts in 4 ordered requests at 450ms simulated latency in '+(Date.now()-start)+'ms.');
  await shot('ordered');
  await close();
  requests.length=0; mode='partial';
  await open(true);
  const scoped=['LINE-A','LINE-B','LINE-C','LINE-D','LINE-E'];
  await burst(scoped);
  await settled();
  assert.equal(requests.length,3);
  assert.ok(requests.every(({action,data})=>data.load_id===selected.id && data.item_id===line.item_id && data.version===line.version &&
    (action==='erbil_scan_line'||(action==='erbil_scan_batch' && data.scope==='line'))));
  assert.deepEqual(requests.at(-1).data.codes,scoped.slice(2));
  await burst(['LINE-F','OTHER-LINE','LINE-G']);
  await page.waitForFunction(()=>document.querySelector('[data-queue] details')?.textContent.includes('OTHER-LINE') &&
    document.querySelector('[data-result]')?.textContent.includes('LINE-G'));
  assert.ok(!saved.has('OTHER-LINE') && saved.has('LINE-G'));
  assert.equal(await dialog.count(),0);
  await close();
  console.log('✓ A partial reply resumes at the untouched label with the exact selected line. Other lines cannot be approved.');

  for (const [failure,lang,title] of [['lost','ar','مسحات غير مؤكدة'],['reversed','en','Unconfirmed scans']]) {
    mode=failure;
    await setSiteLanguage(page,lang);
    await open();
    const codes=[1,2,3,4].map(i=>failure.toUpperCase()+'-'+i);
    const before=saved.size;
    await burst(codes);
    await page.getByText(title,{exact:true}).waitFor();
    await page.waitForFunction(()=>document.querySelector('[data-queue] .gco-miss')?.textContent.includes('3'));
    assert.equal(await page.locator('[data-log] li:not(.bad)').count(),1,'no success on a lost or malformed reply');
    await shot(failure);
    await page.locator('[data-retry]').click();
    await settled();
    assert.equal(saved.size,before+codes.length);
    await close();
  }
  console.log('✓ Lost and out-of-order replies remain unconfirmed. Retrying one group never increases counts twice.');

  await setSiteLanguage(page,'ckb');
  await open();
  requests.length=0;
  await burst(['LOAD-A','LOAD-B','OTHER-ONE','WAIT-A','WAIT-B']);
  await dialog.waitFor();
  assert.ok(saved.has('LOAD-B')&&!saved.has('OTHER-ONE')&&!saved.has('WAIT-A'));
  await page.reload();
  await pending.waitFor();
  // The count on the button is read again at any moment, also under a finger. Safari gives no click when the pressed
  // words are replaced by new ones before the finger leaves.
  const press=await pending.boundingBox();
  await page.mouse.move(press.x+press.width/2,press.y+press.height/2);
  await page.mouse.down();
  await page.evaluate(()=>window.gcScanJournal.refresh());
  await page.mouse.up();
  await page.locator('[data-gc-pending] .gc-journal-row').filter({hasText:'54'}).first().waitFor();
  const blocked=page.locator('[data-gc-pending] .gc-journal-row').filter({hasText:'WAIT-A'});
  await blocked.waitFor();
  assert.equal(await blocked.locator('[data-send]').count(),0);
  await page.locator('[data-retry-pending]').click();
  await page.waitForTimeout(320);
  assert.ok(!saved.has('OTHER-ONE')&&!saved.has('WAIT-A'));
  await shot('paused');
  await page.locator('[data-gc-pending] [data-send]').first().click();
  await dialog.locator('[data-decision=accept]').click();
  await page.waitForFunction(()=>document.querySelector('[data-op=pending]')?.dataset.pendingCount==='0');
  assert.deepEqual(requests.slice(-3).map(r=>r.data.tracking),['OTHER-ONE','WAIT-A','WAIT-B']);
  assert.ok(saved.has('OTHER-ONE')&&saved.has('WAIT-A')&&saved.has('WAIT-B'));
  await close();
  console.log('✓ A different load pauses later receipts across reload and reconnect until a separate, bound confirmation.');

  const beforeAuth=requests.length;
  const authResult=await page.evaluate(async()=>{
    const auth=window.gcSupabase.auth, original=auth.getSession;
    const snapshot=await auth.getSession();
    let release, state='waiting';
    const held=new Promise(resolve=>{release=resolve;});
    auth.getSession=()=>held;
    try {
      const request=window.gcCargoKit.api('',{method:'POST',timeout:120,actorId:window.gcStaffIdentity.id,
        json:{action:'erbil_scan',data:{tracking:'AUTH-PILOT'}}})
        .then(()=>{state='accepted';},()=>{state='rejected';});
      await new Promise(resolve=>setTimeout(resolve,460));
      const expired=state;
      release(snapshot);
      await request;
      return [expired,state];
    } finally {auth.getSession=original;}
  });
  assert.deepEqual(authResult,['rejected','rejected']);
  assert.equal(requests.length,beforeAuth,'renewal after timeout must not send a late scan');
  console.log('✓ The receipt deadline includes a stalled session lookup. No late request after renewal.');

  mode='operator';
  await open();
  await burst(['OWNER-A','OWNER-B','OWNER-C']);
  await page.waitForFunction(()=>window.gcStaffIdentity?.id==='other');
  await page.locator('#gcoScanCode').waitFor({state:'detached'});
  assert.equal(await page.locator('[data-log] li').count(),0,'no earlier receipts appear under another session');
  await page.evaluate(()=>window.gcScanJournal.show());
  assert.equal(await page.locator('[data-gc-pending] .gc-journal-row').count(),0);
  await page.evaluate(()=>{
    window.gcStaffIdentity=window.originalUser;
    window.dispatchEvent(new CustomEvent('gc:staff-verified'));
  });
  await page.locator('[data-gc-pending]').waitFor({state:'detached'});
  await page.waitForFunction(()=>document.querySelector('[data-op=pending]')?.dataset.pendingCount==='0');
  await open();
  await page.evaluate(()=>{
    window.gcStaffIdentity={id:'other'};
    window.dispatchEvent(new CustomEvent('gc:staff-verified'));
  });
  await page.locator('#gcoScanCode').waitFor({state:'detached'});
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('✓ A different operator cannot see the delayed receipt or the previous operator’s queue.');
} finally {await browser.close();}
