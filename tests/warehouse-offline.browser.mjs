// Synthetic offline, reload, pre-alert and summary checks. No live data.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';
import { cargoLoadsMock } from './harness/mock-supabase.mjs';
const browser = await launchStaffBrowser();
const posts = [], summaries = [], inbound = [];
const hold = 'JTE300000000777';
let retries = 0;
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
        if (action === 'receive_summary') { summaries.push(data); return {ok:true,parcels:data.trackings.length}; }
        if (action === 'erbil_scan') { inbound.push(data.tracking); return {ok:true,scan:{tracking_number:data.tracking}}; }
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
    if (!db.objectStoreNames.contains('jobs')) return false;
    const all = await new Promise(resolve => {
      const req = db.transaction('jobs').objectStore('jobs').getAll();
      req.onsuccess = () => resolve(req.result);
    });
    db.close();
    return all.length === n && all.every(row => row.cipher instanceof ArrayBuffer && !row.form && !JSON.stringify(row).includes('GC-340'));
      },n);
      if (ok) return;
      await page.waitForTimeout(130);
    }
    assert.fail('Unable to confirm '+n+' encrypted queue entries');
  };
  await start(); await setOnline(false);
  await scan('JTE300000000123'); await scan('JTE300000000124');
  await storage(2);
  assert.equal(posts.length,0);
  await setOnline(true);
  await page.waitForFunction(() => Number(document.querySelector('#glModal [data-count]')?.textContent) === 2);
  assert.deepEqual(posts.map(p => p.code),['JTE300000000123','JTE300000000124']);
  assert.ok(posts.every(p => p.session && p.session === posts[0].session && p.gc === 'GC-340'));
  await page.locator('#glModal [data-finish]').click();
  await storage(0);
  assert.deepEqual(summaries[0].trackings,posts.map(p => p.code));
  console.log('✓ Approved scans persist encrypted and reconnect in order with one summary');
  await page.evaluate(() => window.gcCargoKit.closeModal());
  await start(); await setOnline(false);
  await scan('JTE300000000125'); await storage(1);
  await page.evaluate(() => window.gcCargoKit.closeModal());
  await page.waitForTimeout(120);
  await page.evaluate(() => {
    window.savedStaff = window.gcStaffIdentity;
    window.gcStaffIdentity = {...window.savedStaff,id:'22222222-3333-4444-8555-666666666666'};
  });
  await setOnline(true); await page.waitForTimeout(500);
  assert.equal(posts.length,2);
  await page.evaluate(() => window.gcScanJournal.show());
  assert.doesNotMatch(await page.locator('[data-gc-pending]').innerText(),/JTE|GC-340/);
  await page.evaluate(() => { window.gcStaffIdentity=window.savedStaff; window.gcCargoKit.closeModal(); });
  await page.reload();
  await page.waitForSelector('[data-receive]');
  await storage(0);
  assert.equal(posts.length,3); assert.equal(summaries.length,2);
  assert.equal(posts.at(-1).code,'JTE300000000125');
  console.log('✓ A different staff login cannot view or send a queue. Reload sends the original receipt once');
  await start(); await setOnline(false); await scan(hold); await storage(1);
  await page.reload(); await page.waitForSelector('[data-receive]');
  await page.waitForTimeout(700);
  assert.equal(retries,1); assert.equal(posts.length,3);
  await page.evaluate(() => window.gcScanJournal.show());
  await page.locator('[data-gc-pending] [data-send]').click();
  await page.waitForSelector('.gc-lr-review[open][data-reason=prealert]');
  assert.equal(posts.length,3);
  await page.locator('.gc-lr-review [data-decision=accept]').click();
  await storage(0);
  assert.equal(posts.length,4); assert.equal(posts.at(-1).approved,'GC-240'); assert.equal(posts.at(-1).force,'1');
  assert.equal(summaries.length,3);
  console.log('✓ A conflicting pre-alert after reload waits for explicit staff confirmation');
  await page.evaluate(() => window.gcCargoKit.closeModal());
  await page.evaluate(() => window.gcCargoOps.erbilScan());
  await setOnline(false); await scan('JTE300000000127'); await storage(1);
  await page.reload(); await page.waitForSelector('[data-receive]'); await storage(0);
  assert.deepEqual(inbound,['JTE300000000127']);
  assert.deepEqual(errors,[]);
  console.log('✓ Inbound scans survive a reload and never enter the outbound receipt flow');
} finally { await browser.close(); }
