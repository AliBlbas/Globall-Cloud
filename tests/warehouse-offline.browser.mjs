// Synthetic offline, reload, pre-alert and summary checks. No live data.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';
import { cargoLoadsMock } from './harness/mock-supabase.mjs';
const browser = await launchStaffBrowser();
const posts = [], summaries = [], inbound = [];
const hold = 'JTE300000000777';
let retries = 0, inboundReady = false, inboundReceipts = 0;
const field = (body, name) => body.match(new RegExp('name="' + name + '"\\r\\n\\r\\n([^\\r]*)\\r\\n'))?.[1];
const overrides = {
  'fn:cargo-loads': (url,req) => {
    if (url.searchParams.get('view') === 'customer') return {ok:true,customer:{gc_code:'GC-340',name:'Test',is_active:true}};
    if (req.method() === 'POST') {
      if (req.headers()['content-type']?.startsWith('multipart/')) {
        const body = req.postData();
        posts.push({code:field(body,'tracking_number'),session:field(body,'session'),gc:field(body,'gc_code'),
          approved:field(body,'prealert_gc'),force:field(body,'prealert_ok')});
      } else {
        const {action,data} = req.postDataJSON();
        if (action === 'receive_summary' || action === 'review_receive') {
          if (action === 'receive_summary') summaries.push(data);
          const customer={id:'cust-340',gc_code:'GC-340',name:'Test',has_account:true};
          return {ok:true,parcels:data.trackings.length,review_key:'a'.repeat(64),
            item:{id:data.item_id,load_id:data.load_id,boxes:0,pieces:data.trackings.length,updated_at:'test',
              directory_customer_id:customer.id,gc_code:customer.gc_code,item_type:data.item_type},
            load:{id:data.load_id,load_code:'54',origin:'dubai',status:'receiving'},customer,
            photo_trackings:data.trackings.filter(n=>n==='JTE300000000125'),notification:{linked:true,queued:true}};
        }
        if (action === 'erbil_scan') {
          inbound.push(data.tracking);
          const scan = {tracking_number:data.tracking,first_scan:inbound.length === 1};
          // Truncated until staff press Retry. A reload may resend on its own more than once.
          if (!inboundReady) return {ok:true,scan};
          inboundReceipts++;
          const counts = {expected:1,in_erbil:1};
          return {ok:true,scan,load:{id:'fixture-load'},item:{id:'fixture-item'},cartons:counts,load_cartons:counts};
        }
      }
    }
    return cargoLoadsMock(url,req);
  },
};
try {
  const {page,errors} = await staffPage(browser,{tab:'loads',overrides,width:375});
  await page.route('**/functions/v1/cargo-loads**',route => {
    const req = route.request(), body = req.postData() || '';
    if (req.method() !== 'POST' || field(body,'tracking_number') !== hold || field(body,'prealert_ok')) return route.fallback();
    retries++;
    return route.fulfill({status:409,json:{code:'prealert_other_customer',owner:{gc_code:'GC-240'},error:'pre-alert'},
      headers:{'access-control-allow-origin':'*'}});
  });
  async function start() {
    await page.locator('[data-receive]').first().click();
    await page.locator('#glGc').fill('GC-340');
    await page.waitForFunction(() => document.querySelector('.gl-customer')?.textContent.includes('GC-340'));
    await page.locator('#glModal [data-bulk-scan]').click();
    await page.waitForSelector('#gcbCode:enabled');
  }
  const setOnline = on => page.evaluate(on => {
    Object.defineProperty(navigator,'onLine',{get:() => on,configurable:true});
    dispatchEvent(new Event(on ? 'online' : 'offline'));
  },on);
  const scan = async value => {
    const input = page.locator('#glModal [data-code]');
    await input.fill(value);
    await input.press('Enter');
  };
  const storage = async n => {
    for (let i=0;i<100;i++) {
      const ok = await page.evaluate(async n => {
        const db = await new Promise((resolve,reject) => {
          const req = indexedDB.open('gc-receive-v1');
          req.onsuccess = () => resolve(req.result); req.onerror = reject;
        });
        if (!db.objectStoreNames.contains('jobs')) { db.close(); return false; }
        const all = await new Promise(resolve => {
          const req = db.transaction('jobs').objectStore('jobs').getAll();
          req.onsuccess = () => resolve(req.result);
        });
        db.close();
        const safe = all.length === n && all.every(row => row.cipher instanceof ArrayBuffer && !row.form && !JSON.stringify(row).includes('GC-340'));
        return safe ? {session:all[0]?.session} : null;
      },n);
      if (ok) return ok.session;
      await page.waitForTimeout(130);
    }
    assert.fail('Unable to confirm '+n+' encrypted queue entries');
  };
  const approve = async (n, resume=false) => {
    if (resume) {
      if (!await page.locator('[data-gc-pending]').count()) await page.evaluate(()=>window.gcScanJournal.show());
      await page.locator('[data-open-review]').click({timeout:26000});
    }
    await page.locator('[data-confirm-review]:enabled').waitFor({timeout:10000});
    assert.equal(summaries.length,n,'no notice before explicit confirmation');
    await page.locator('[data-confirm-review]').click();
    await page.locator('[data-summary] .gcb-done').waitFor();
  };
  const batch = Array.from({length:10}, (_,i) => (i % 2 ? '49000000000' : 'JTE300000000') + (200+i));
  await start(); await setOnline(false);
  for (const code of batch) await scan(code);
  await scan(batch[0]); await scan(batch.at(-1));
  await storage(batch.length);
  assert.equal(posts.length,0);
  await setOnline(true);
  await page.waitForFunction(n => Number(document.querySelector('#glModal [data-count]')?.textContent) === n, batch.length);
  assert.deepEqual(posts.map(p => p.code),batch);
  assert.ok(posts.every(p => p.session && p.session === posts[0].session && p.gc === 'GC-340'));
  await page.locator('#glModal [data-finish]').click();
  await approve(0);
  await storage(0);
  assert.deepEqual(summaries[0].trackings,posts.map(p => p.code));
  console.log('✓ Ten encrypted waybills reconnect in order, ignore repeats and wait for explicit notice approval');
  await page.evaluate(() => window.gcCargoKit.closeModal());
  await start(); await setOnline(false);
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
    const ctx = canvas.getContext('2d'); ctx.fillStyle='white'; ctx.fillRect(0,0,640,360);
    ctx.fillStyle='black'; ctx.fillText('JTE300000000125', 40, 40);
    const photo = new File([await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg'))],'test.jpg',{type:'image/jpeg'});
    window.gcLabelReader.scan = async () => ({tracking:'JTE300000000125',trackingMethod:'barcode',format:'code_128',
      gc:'GC-340',gcCodes:['GC-340'],gcCertain:true,photo});
  });
  await page.locator('#glModal [data-label-photo]').click();
  await storage(1);
  await page.evaluate(() => window.gcCargoKit.closeModal());
  await page.waitForTimeout(120);
  await page.evaluate(() => {
    window.savedStaff = window.gcStaffIdentity;
    window.gcStaffIdentity = {...window.savedStaff,id:'22222222-3333-4444-8555-666666666666'};
  });
  await setOnline(true); await page.waitForTimeout(500);
  assert.equal(posts.length,batch.length);
  await page.evaluate(() => window.gcScanJournal.show());
  assert.doesNotMatch(await page.locator('[data-gc-pending]').innerText(),/JTE|GC-340/);
  await page.evaluate(() => { window.gcStaffIdentity=window.savedStaff; window.gcCargoKit.closeModal(); });
  await page.addInitScript(() => {
    const send = window.fetch.bind(window);
    window.fetch = async (url, init) => {
      if (init?.body instanceof FormData && init.body.get('tracking_number') === 'JTE300000000125') {
        const file = init.body.get('photos');
        window.replayedJpeg = file instanceof File && file.type==='image/jpeg' && file.size>100 &&
          new Uint8Array(await file.slice(0,2).arrayBuffer()).join(',')==='255,216';
      }
      return send(url,init);
    };
  });
  await page.reload();
  await page.waitForSelector('[data-receive]');
  await approve(1,true);
  await storage(0);
  assert.equal(posts.length,batch.length+1); assert.equal(summaries.length,2);
  assert.equal(posts.at(-1).code,'JTE300000000125');
  assert.equal(await page.evaluate(()=>window.replayedJpeg),true,'same receipt has one real JPEG after offline reload');
  console.log('✓ A different staff login cannot view or send a queue. Reload sends the original receipt once');
  await page.locator('#glModal .modal-head [data-close]').click();
  await start(); await setOnline(false); await scan(hold); await storage(1);
  await page.reload(); await page.waitForSelector('[data-receive]');
  // Wait for the actual customer conflict in the persisted queue. Decryption,
  // lock handoff and the HTTP reply can all outlast the first paint.
  await page.evaluate(() => window.gcScanJournal.show());
  const held = page.locator('[data-gc-pending] .gc-journal-row')
    .filter({hasText:hold}).filter({hasText:'GC-240'}).filter({hasText:'GC-340'});
  await held.waitFor({state:'visible',timeout:25000});
  assert.equal(retries,1); assert.equal(posts.length,batch.length+1);
  assert.equal(summaries.length,2);
  await held.locator('[data-send]').click();
  await page.waitForSelector('.gc-lr-review[open][data-reason=prealert]');
  assert.equal(posts.length,batch.length+1);
  await page.locator('.gc-lr-review [data-decision=accept]').click();
  await approve(2,true);
  await storage(0);
  assert.equal(posts.length,batch.length+2); assert.equal(posts.at(-1).approved,'GC-240'); assert.equal(posts.at(-1).force,'1');
  assert.equal(summaries.length,3); assert.equal(retries,1);
  console.log('✓ A conflicting pre-alert after reload waits for explicit staff confirmation');
  await page.evaluate(() => window.gcCargoKit.closeModal());
  await page.evaluate(() => window.gcCargoOps.erbilScan());
  await setOnline(false); await scan('JTE300000000127'); await storage(1);
  await page.reload(); await page.waitForSelector('[data-receive]');
  await page.waitForFunction(()=>document.querySelector('[data-op=pending]')?.dataset.pendingCount==='1');
  await storage(1);
  await page.locator('[data-op=pending]').first().click();
  assert.ok(inbound.length >= 1); assert.equal(inboundReceipts,0);
  inboundReady = true;
  await page.locator('[data-retry-pending]').click();
  await storage(0);
  assert.ok(inbound.length >= 2 && inbound.every(code => code === 'JTE300000000127'));
  assert.equal(inboundReceipts,1);
  await page.locator('#glModal [data-close]').first().click();
  console.log('✓ An inbound scan survives a reload and a truncated reply until a complete receipt is verified');

  // A second tab can retain the session lock during reconnection.
  // The observer forwards real Web Locks without changing their outcome.
  await start(); await setOnline(false); await scan('JTE300000000128');
  const session = await storage(1);
  assert.ok(session);
  await page.evaluate(() => window.gcCargoKit.closeModal());
  const peer = await page.context().newPage();
  const peerUrl = new URL('/test-queue-owner',page.url()).href;
  await peer.route(peerUrl,route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Lock owner</title>'}));
  await peer.goto(peerUrl);
  await peer.evaluate(session=>new Promise((ready,reject)=>{
    const timeout=setTimeout(()=>reject(new Error('Second tab could not obtain lock')),10000);
    navigator.locks.request('gc-intake-'+session,()=>new Promise(release=>{
      clearTimeout(timeout);
      window.releaseQueue=release;
      ready(true);
    })).catch(reject);
  }),session);
  await page.bringToFront();
  await page.evaluate(session=>{
    const request=navigator.locks.request.bind(navigator.locks);
    navigator.locks.request=(key,opts,fn)=>{
      if (key!=='gc-intake-'+session || !opts?.ifAvailable) return request(key,opts,fn);
      return request(key,opts,lock=>{
        if (!lock) window.observedBusy=true;
        return fn(lock);
      });
    };
  },session);
  await setOnline(true);
  await page.waitForFunction(()=>window.observedBusy===true,null,{polling:120});
  await storage(1);
  await page.waitForFunction(()=>document.querySelector('[data-op="pending"]')?.textContent.includes('·'),null,{polling:120});
  assert.equal(posts.length,batch.length+2); assert.equal(summaries.length,3);
  // set() resolves once the language is shown; it may load its messages first.
  const labels = await page.evaluate(async () => {
    const original=window.GCLocale.lang;
    const results=[];
    for (const code of ['en','ar','ckb']) {
      await window.GCLocale.set(code);
      results.push(document.querySelector('[data-op="pending"]').textContent);
    }
    await window.GCLocale.set(original);
    return results;
  });
  assert.deepEqual(labels,['Pending scans · 1','المسحات المعلّقة · 1','سکانە چاوەڕوانەکان · 1']);
  await peer.evaluate(()=>window.releaseQueue());
  // Reconnection may complete the receipt on its own, never the summary.
  await approve(3,true);
  await storage(0);
  assert.equal(posts.length,batch.length+3); assert.equal(summaries.length,4);
  assert.equal(posts.at(-1).code,'JTE300000000128');
  assert.deepEqual(summaries.at(-1).trackings,['JTE300000000128']);
  await peer.close();
  await page.evaluate(()=>window.gcCargoKit.closeModal());
  assert.deepEqual(errors,[]);
  console.log('✓ A temporary lock in another tab releases and the original receipt completes exactly once');

  // Other origins keep their existing automatic summary and recovery flow.
  // A missing receipt or a partial summary after a reload requires staff
  // review. A retry must post only the original summary, never a parcel.
  let outcome = 'partial';
  const receipts = posts.length, summariesSeen = [];
  let accepted = 0;
  await page.route('**/functions/v1/cargo-loads**', route => {
    const req = route.request();
    if (req.method()!=='POST' || !req.headers()['content-type']?.startsWith('application/json')) return route.fallback();
    const body = req.postDataJSON();
    if (body.action!=='receive_summary') return route.fallback();
    summariesSeen.push(body.data);
    if (outcome==='success') accepted++;
    const [status,json] = outcome==='missing' ? [404,{error:'Line not found'}]
      : outcome==='temporary' ? [503,{error:'Temporary'}]
      : [200,{ok:true,parcels:outcome==='partial'?1:body.data.trackings.length,whatsapp_text:'Only after confirmation'}];
    return route.fulfill({status,json,headers:{'access-control-allow-origin':'*'}});
  });
  const review = page.locator('[data-summary-review]');
  const newBatch = async (a,b) => {
    await page.locator('[data-receive]').first().waitFor();
    await page.evaluate(async()=>{
      const load=gcCargoKit.state.loads.find(l=>l.load_code==='54');
      await gcCargoOps.bulkReceive({...load,origin:'china',mode:'air'}, {gc:'GC-340',type:'SHEIN'});
    });
    await scan(a); await scan(b);
    await page.waitForFunction(()=>Number(document.querySelector('#glModal [data-count]')?.textContent)===2);
    await storage(2);
  };
  const openReview = async () => {
    await page.waitForFunction(()=>document.querySelector('[data-op=pending]')?.dataset.pendingCount==='2');
    await page.evaluate(()=>window.gcScanJournal.show());
    await review.waitFor();
    assert.equal(await page.locator('[data-retry-pending]:visible').count(),0);
    assert.equal(await review.locator('[data-send]').count(),0);
  };
  await newBatch('JTE300000000401','JTE300000000402');
  await page.locator('#glModal [data-finish]').click();
  await page.locator('[data-summary-issue]').waitFor();
  assert.equal(await page.locator('[data-share]').count(),0);
  await page.evaluate(()=>window.gcCargoKit.closeModal());
  await openReview();
  assert.equal(summariesSeen.length,1);
  assert.equal(await review.locator('details bdi').count(),2);
  await page.reload();
  await openReview();
  assert.equal(summariesSeen.length,1);
  outcome='success';
  await review.locator('[data-summary-retry]').click();
  await storage(0);
  assert.equal(summariesSeen.length,2);
  assert.deepEqual(summariesSeen[1],summariesSeen[0]);
  assert.equal(posts.length,receipts+2);
  await page.evaluate(()=>window.gcCargoKit.closeModal());
  await page.reload();
  outcome='missing';
  await newBatch('JTE300000000403','JTE300000000404');
  await page.reload();
  await openReview();
  assert.equal(summariesSeen.length,3);
  const dismissLocal = async accept => {
    const dialog = page.waitForEvent('dialog');
    const click = review.locator('[data-summary-drop]').click();
    const shown = await dialog;
    assert.equal(shown.type(), 'confirm');
    if (accept) await shown.accept(); else await shown.dismiss();
    await click;
  };
  await dismissLocal(false);
  await storage(2);
  await dismissLocal(true);
  await storage(0);
  await review.waitFor({state:'hidden'});
  assert.equal(summariesSeen.length,3);
  assert.equal(posts.length,receipts+4);
  await page.evaluate(()=>window.gcCargoKit.closeModal());
  outcome='temporary';
  await newBatch('JTE300000000405','JTE300000000406');
  await page.reload();
  await page.waitForFunction(()=>document.querySelector('[data-op=pending]')?.dataset.pendingCount==='2');
  await page.evaluate(()=>window.gcScanJournal.show());
  await page.locator('.gc-journal-row').first().waitFor();
  assert.equal(await review.count(),0);
  outcome='success';
  await page.locator('[data-retry-pending]').click();
  await storage(0);
  // A page that finishes loading late asks once more by itself: every attempt carries the same summary, one is accepted.
  assert.ok(summariesSeen.length>=5);
  for (const again of summariesSeen.slice(4)) assert.deepEqual(again,summariesSeen[3]);
  assert.equal(accepted,2);
  assert.equal(posts.length,receipts+6);
  assert.deepEqual(errors,[]);
  console.log('✓ Receipts wait for review after a missing line or partial reply. Only the original summary is retried.');
} finally { await browser.close(); }
