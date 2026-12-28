// Use the Pages build with the real staff scripts and an isolated Edge fixture.
// No production account, network writes, camera frames or customer data.
import assert from 'node:assert/strict';
import { launchStaffBrowser, setSiteLanguage, staffPage } from './harness/staff-page.mjs';
import { cargoLoadsMock } from './harness/mock-supabase.mjs';

const browser = await launchStaffBrowser();
const A = '7a1f0000-0000-4000-8000-000000000053', B = '7a1f0000-0000-4000-8000-0000000000c1';
const parcel = '1d37dd84-7625-47b5-8428-69bb7f1533d9';
const selected = {id:A,load_code:'53'}, actual = {id:B,load_code:'CN-SEA-1'};
const requests = [], saved = new Set();
// One nine-carton line printed in two runs. Both runs start at C001.
const single='GC-1005-AAA1BBB2-C001', group='GC-1005-BB33FF44-C';
const labels = new Map([single,...Array.from({length:8},(_,i)=>group+'00'+(i+1))].map(code=>[code,{
  code,kind:'sticker',carton_no:Number(code.slice(-3)),carton_total:code===single?1:8
}]));
let lost = false;
let count = 98;
const receipt = () => ({
  cartons_in_erbil:count,cartons_expected:100,cartons_registered:100,
  carton_lines_unknown:0,receipt_status:count === 100 ? 'complete' : 'partial',
});
function fixture(url,req) {
  const out = cargoLoadsMock(url,req);
  const load = out.loads?.find(l=>l.id===A) || out.load;
  if (load?.id===A) Object.assign(load,receipt());
  if (out.items) out.items.forEach((item,i) => {
    const expected = i===0 ? 95 : 1;
    Object.assign(item,{cartons_expected:expected,cartons_registered:expected,
      cartons_in_erbil:i ? expected : count-5});
  });
  if (out.item) {
    out.cartons = { expected:95,registered:95,in_erbil:93,complete:false,missing:2,not_scanned:[] };
    out.parcels = [{tracking_number:'JTE3000000001'}];
    out.sticker_set = {stickers:[{code:'GC-1005-AAAABBBB-C001',carton:1,total:1}]};
  }
  return out;
}
const logPath = process.env.GC_RECEIPT_SHOTS;
try {
  const {page,errors} = await staffPage(browser,{tab:'loads-erbil',width:390,overrides:{'fn:cargo-loads':fixture}});
  page.setDefaultTimeout(12000);
  const shot = async name => { if(logPath) await page.screenshot({path:logPath+'/'+name+'.png'}); };
  await page.route('**/functions/v1/cargo-loads**',async route=>{
    const req=route.request();
    if(req.method()!=='POST' || !req.headers()['content-type']?.includes('application/json')) return route.fallback();
    const {action,data}=req.postDataJSON();
    if(action!=='erbil_scan') return route.fallback();
    requests.push(data);
    const respond = (status,json)=>route.fulfill({status,json,headers:{'access-control-allow-origin':'*'}});
    if(labels.has(data.tracking)){
      const label=labels.get(data.tracking);
      labels.delete(data.tracking);
      const cartons={expected:9,registered:9,in_erbil:9-labels.size,missing:labels.size,
        complete:!labels.size,not_scanned:[...labels.values()]};
      return respond(200,{ok:true,load:{...selected,status:'arrived'},other_load:false,
        item:{id:'split',gc_code:'GC-1005',item_type:'Goods'},
        scan:{...label,tracking_number:data.tracking,first_scan:true},
        cartons,load_cartons:{...cartons,lines:1,lines_complete:0,receipt_status:'partial'}});
    }
    const other = data.tracking.startsWith('OTHER-');
    if (other && !data.confirmed_load_id) {
      return respond(409,{code:'load_confirmation_required',tracking_number:data.tracking,
        expected_load:selected,actual_load:actual,parcel_id:parcel,error:'This carton belongs to another load. Confirm before receiving.'});
    }
    if (other && (data.confirmed_load_id!==B || data.confirmed_parcel_id!==parcel || data.load_id!==A)) {
      return respond(409,{code:'load_confirmation_changed',error:'The load or carton changed. Scan it again.'});
    }
    const first=!saved.has(data.tracking);
    saved.add(data.tracking);
    if (data.tracking==='OTHER-LOST' && !lost) {lost=true;return respond(503,{error:'Temporary interruption'});}
    if (!other && first) count++;
    const n=other ? 1 : count, expected=other ? 3 : 100, complete=n===expected;
    return respond(200,{
      ok:true,other_load:other,confirmed_other_load:other,load:{...(other?actual:selected),status:'arrived'},
      item:{id:'fixture',gc_code:'GC-1005',item_type:'SHEIN'},scan:{tracking_number:data.tracking,first_scan:first,kind:'carrier'},
      cartons:{expected,in_erbil:n,missing:expected-n,complete},
      load_cartons:{expected,in_erbil:n,missing:expected-n,lines:1,lines_complete:complete?1:0,receipt_status:complete?'complete':'partial'}
    });
  });
  const dialog=page.locator('.gc-lr-review[data-reason="load"]');
  const scan=async tracking=>{
    const input=page.locator('#gcoScanCode');
    await input.fill(tracking);await input.press('Enter');
  };
  const online = on => page.evaluate(on=>{
    Object.defineProperty(navigator,'onLine',{get:()=>on,configurable:true});
    dispatchEvent(new Event(on?'online':'offline'));
  },on);
  async function stored(n) {
    // Playwright's waitForFunction can settle on the first Promise, even if
    // it resolves false. Wait for a committed IndexedDB read on every poll.
    const deadline=Date.now()+12000;
    let count;
    do {
      count=await page.evaluate(async ()=>{
        const db=await new Promise((ok,bad)=>{const r=indexedDB.open('gc-receive-v1');r.onsuccess=()=>ok(r.result);r.onerror=bad;});
        try {
          if(!db.objectStoreNames.contains('jobs')) return -1;
          const rows=await new Promise((ok,bad)=>{
            const tx=db.transaction('jobs');
            const r=tx.objectStore('jobs').getAll();
            tx.oncomplete=()=>ok(r.result);
            tx.onabort=()=>bad(tx.error);
          });
          if(!rows.every(r=>r.cipher instanceof ArrayBuffer && !r.form && !JSON.stringify(r).includes('OTHER-'))) {
            throw new Error('A pending carton was not kept encrypted');
          }
          return rows.length;
        } finally { db.close(); }
      });
      if(count===n) return;
      await page.waitForTimeout(50);
    } while(Date.now()<deadline);
    assert.equal(count,n,'stored scan count');
  }
  const close = () => page.locator('#glModal [data-close]').first().click();
  const lang = async code => {
    await setSiteLanguage(page, code);
    await page.waitForFunction(code=>window.GCLocale.lang===code,code);
  };
  await page.locator('[data-eb="arrived"]').click();
  const row = page.locator('tr[data-load="'+A+'"]');
  await row.locator('[data-receipt="partial"]').waitFor();
  await row.locator('.gl-view-load').click();
  const panel=page.locator('#view .gl-receipt');
  await panel.waitFor();
  assert.match(await panel.innerText(),/98\s*\/\s*100/);
  assert.match(await panel.innerText(),/98%/);
  assert.equal(await panel.locator('progress').getAttribute('value'),'98');
  await panel.locator('[data-show-missing]').click();
  assert.equal(await page.locator('[data-filter=missing]').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('[data-item]').count(),1);
  await page.locator('[data-item] [data-open]').click();
  const missing=page.locator('#glModal .gl-missing');
  await missing.waitFor();
  assert.match(await missing.innerText(),/JTE3000000001/);
  assert.match(await missing.innerText(),/GC-1005-AAAABBBB-C001/);
  await close();
  console.log('✓ Load list, detail and a previously weighed line show 98/100 and exact outstanding tracking codes.');
  for (const [code,width,title,remaining] of [
    ['ckb',320,'ئەم کارتۆنە هی بارێکی ترە','کارتۆن ماوە'],
    ['ar',390,'هذا الكرتون يتبع شحنة أخرى','كراتين متبقية'],
    ['en',1280,'Carton belongs to another load','cartons left'],
  ]) {
    await page.setViewportSize({width,height:844});await lang(code);
    await page.evaluate(()=>scrollTo(0,0));
    await page.waitForFunction(t=>document.querySelector('#view .gl-receipt')?.textContent.includes(t),remaining);
    assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+2));
    await shot('panel-'+code);
    await page.locator('[data-op=erbilScan]').first().click();
    const tracking='OTHER-'+code.toUpperCase();
    await scan(tracking);
    await dialog.waitFor();
    await page.waitForFunction(t=>document.getElementById('gcLrWarning')?.textContent===t,title);
    const text=await dialog.innerText();
    assert.ok(text.includes('53') && text.includes('CN-SEA-1') && text.includes(tracking),text);
    assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().width<=innerWidth));
    await shot('warning-'+code);
    assert.equal(saved.size,0);
    assert.equal(requests.at(-1).load_id,A);
    await page.keyboard.type('OTHER-NEW');await page.keyboard.press('Enter');
    assert.ok(await dialog.isVisible());
    if (code==='ckb') await page.keyboard.press('Escape');
    else await dialog.locator('[data-decision=skip]').click();
    await dialog.waitFor({state:'detached'});
    await stored(0);
    assert.ok(!saved.size && await page.locator('#gcoScanCode').isVisible());
    await close();
  }
  console.log('✓ Three languages and 320px to desktop. Skip, Escape and a keyboard burst during a warning never approve a receipt.');
  await page.setViewportSize({width:390,height:844});
  await page.locator('[data-op=erbilScan]').first().click();
  await scan('OTHER-APPROVE');
  await dialog.waitFor();
  assert.deepEqual([...saved],[]);
  await dialog.locator('[data-decision=accept]').click();
  await page.locator('[data-result] .gco-result.ok').waitFor();
  await stored(0);
  assert.deepEqual(requests.at(-1),{tracking:'OTHER-APPROVE',load_id:A,confirmed_load_id:B,confirmed_parcel_id:parcel});
  assert.deepEqual([...saved],['OTHER-APPROVE']);
  await scan('MATCH-99');
  await page.waitForFunction(()=>document.querySelector('[data-progress] progress')?.value===99);
  assert.deepEqual(requests.at(-1),{tracking:'MATCH-99',load_id:A});
  const once=requests.length;
  await scan('MATCH-99');
  await page.locator('[data-result] .gco-result.warn').waitFor();
  assert.equal(requests.length,once);
  await scan('MATCH-100');
  await page.locator('[data-progress] [data-receipt=complete]').waitFor();
  await stored(0);
  assert.ok((await page.locator('[data-progress]').innerText()).includes('100%'));
  await close();
  await page.locator('#view .gl-receipt[data-receipt=complete]').waitFor();
  assert.equal(await page.locator('[data-filter=missing]').count(),0);
  console.log('✓ Explicit approval receives on B once. Following scans stay on A, duplicates do not increment, and the last receipt shows 100%.');

  await page.evaluate(load=>window.gcCargoOps.erbilScan(load),selected);
  await scan('OTHER-LOST');
  await dialog.locator('[data-decision=accept]').click();
  await page.locator('[data-retry]').waitFor();
  await stored(1);
  await page.locator('[data-retry]').click();
  await stored(0);
  assert.deepEqual(requests.at(-1),requests.at(-2));
  assert.equal(await dialog.count(),0);
  assert.equal(saved.size,4);
  await close();
  console.log('✓ A lost response retries with the same explicit decision, even when the carton has already been received.');

  await page.evaluate(load=>window.gcCargoOps.erbilScan(load),selected);
  await page.setViewportSize({width:320,height:780});
  for(const [tracking,waiting] of [
    [group+'008',[single,group+'001–C007']],
    [group+'004',[single,group+'001–C003',group+'005–C007']],
    [single,[group+'001–C003',group+'005–C007']]
  ]){
    const next=9-labels.size+1;
    await scan(tracking);
    await page.waitForFunction(n=>document.querySelector('[data-progress] progress')?.value===n,next);
    await stored(0);
    for (const root of ['[data-result]','[data-cust-list]']){
      const list=page.locator(root+' .gco-left');
      assert.deepEqual(await list.locator('bdi').allTextContents(),waiting);
      assert.ok(await list.evaluate(e=>e.scrollWidth<=e.clientWidth+1 && e.getBoundingClientRect().right<=innerWidth+1));
    }
    assert.ok((await page.locator('[data-result] .gco-who').textContent()).includes(tracking));
  }
  await close();
  console.log('✓ Separate print batches keep both C001 cartons and split gaps without losing the last remaining batch.');
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(load=>window.gcCargoOps.erbilScan(load),selected);
  await online(false);await scan('OTHER-RELOAD');
  await page.locator('[data-retry]').waitFor();
  await stored(1);
  assert.ok(!requests.some(r=>r.tracking==='OTHER-RELOAD'));
  await page.reload();
  const pending = page.locator('[data-op="pending"]').first();
  await pending.waitFor();
  await page.waitForFunction(()=>document.querySelector('[data-op=pending]')?.dataset.pendingCount==='1');
  await pending.click();
  const review=page.locator('[data-gc-pending] [data-send]').first();
  await review.waitFor();
  await page.waitForFunction(()=>document.querySelector('[data-gc-pending]')?.textContent.includes('CN-SEA-1'));
  await page.locator('[data-retry-pending]').click();
  await online(true);
  await page.waitForTimeout(300);
  assert.equal(requests.filter(r=>r.tracking==='OTHER-RELOAD').length,1);
  assert.equal(saved.size,4);
  await review.click();
  await dialog.locator('[data-decision=skip]').click();
  await stored(1);
  assert.equal(saved.size,4);
  await review.click();
  await dialog.locator('[data-decision=accept]').click();
  await stored(0);
  assert.equal(requests.filter(r=>r.tracking==='OTHER-RELOAD').length,2);
  assert.deepEqual(requests.at(-1),{tracking:'OTHER-RELOAD',load_id:A,confirmed_load_id:B,confirmed_parcel_id:parcel});
  assert.equal(saved.size,5);
  await close();
  console.log('✓ Offline scan after reload is held on this device. Retry-all and reconnection cannot approve it, staff can review and receive once.');

  await page.evaluate(load=>window.gcCargoOps.erbilScan(load),selected);
  await scan('OTHER-CLOSE');
  await dialog.waitFor();
  await page.evaluate(()=>window.gcCargoKit.closeModal());
  await dialog.waitFor({state:'detached'});
  await stored(1);
  await page.waitForFunction(()=>document.querySelector('[data-op=pending]')?.dataset.pendingCount==='1');
  await pending.click();
  await review.waitFor();
  assert.equal(saved.size,5);
  assert.equal(requests.filter(r=>r.tracking==='OTHER-CLOSE').length,1);
  assert.deepEqual(errors,[]);
  console.log('✓ Closing a scanner while a decision is open retains a review, never a confirmed receipt.');
} finally { await browser.close(); }
