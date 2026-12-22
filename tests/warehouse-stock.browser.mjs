// Exercise the shipped Staff UI. Only same-site asset GETs can leave the
// browser. In particular no staff session, label or receipt is ever sent.
import assert from 'node:assert/strict';
import { launchStaffBrowser, setSiteLanguage, staffPage } from './harness/staff-page.mjs';
import { cargoLoadsMock } from './harness/mock-supabase.mjs';

const browser = await launchStaffBrowser();
const stamp = '2026-12-03T18:24:00Z';
const receipt = { id:'receipt-1', gc_code_detected:'GC-244', customer_name:'کەریم', location:'Dubai',
  source_warehouse:'Dubai', origin:'Dubai', destination:'Erbil', batch_code:'B-123', barcode:'QA-5678',
  received_at:stamp, carton_count:2, weight_actual:7, product_type:'SHEIN' };
const other = { ...receipt, id:'receipt-2', customer_name:'Test', batch_code:'B-456', barcode:'QA-56789',
  gc_code_detected:'GC-2441', label_metadata:{ customer_gc_code:'GC-244', private_reference:'hidden-term' } };

const intake = { id:'d1', load_code:'DXB-AIR-54', origin:'dubai', mode:'air', status:'receiving', opened_at:stamp };
const counts = { id:'e1', load_code:'53', origin:'dubai', mode:'land', status:'shipped', shipped_at:stamp, stock_cartons:1 };
const line = { id:'i1', load_id:'d1', customer_label:'کەریم', gc_code:'GC-244', item_type:'SHEIN', pieces:1, boxes:1, received_at:stamp };
const longList = Array.from({length:103}, (_,n) => ({
  ...line, id:'row-'+n, gc_code:'GC-'+(8000+n),customer_label:'Test '+n,
}));
const calls = [];
const writes = [];
let fault = '';
const overrides = {
  'fn:warehouse-receiving/':(_url,req) => {
    if (req.method()==='GET') return {items:[receipt, other, {...receipt, id:'foreign', location:'China', batch_code:'B-OUT'}]};
    const form = req.postDataBuffer().toString('utf8');
    const field = name => form.split('name="'+name+'"')[1]?.split('\r\n\r\n')[1]?.split('\r\n')[0];
    const saved = { id:'retry', gc_code:field('customer_code'), location:field('location'),
      idempotency_key:field('idempotency_key'), carton_count:Number(field('total_packages')) };
    writes.push(saved);
    if (writes.length===1) return {};
    if (writes.length===2) return {receipt:{...saved,gc_code:'GC-2441'}};
    return {receipt:saved,duplicate:true,notification:{in_app_queued:true}};
  },
  'fn:cargo-loads':(url,req) => {
    const p = url.searchParams, view = p.get('view');
    if (view!=='warehouse') return cargoLoadsMock(url,req);
    const place = p.get('place'), origin = p.get('origin') || place;
    const can = {money:false, origins:['dubai']};
    calls.push({ place, origin, after:p.get('after'), line:p.get('line') });
    const data = {ok:true, place, origin, can, items:[], loads:[], next:null};
    if (place==='erbil') {
      const packed = {...line,load_id:counts.id, cartons_expected:1, cartons_in_erbil:1, cartons_delivered:0,
        erbil_arrived_at:null, erbil_photo_count:1};
      return {...data, loads:[counts], items:[packed,{...packed,id:'i2',item_type:'BOOKS',shared_cartons:1,boxes:0}]};
    }
    if (place!=='dubai') return data;
    if (p.get('after')) return {...data, loads:[{...intake,id:'d2',load_code:'62'}],
      items:[{...line,id:'far',load_id:'d2',gc_code:'GC-9898',item_type:'SHOES'}]};
    if (p.get('line')) {
      const page = {...data, loads:[intake], items:[line, {...line,id:'other', customer_label:'Other', gc_code:'GC-2441'}],
        next:{line:'',after:intake.id}};
      if (fault==='missing') delete page.items;
      if (fault==='wrong-origin') page.loads=[{...intake,origin:'china'}];
      if (fault==='stalled') page.next={after:'',line:p.get('line')};
      if (fault==='duplicate') page.items=[longList[0]];
      return page;
    }
    return {...data, loads:[intake], items:longList, next:{after:'',line:'row-102'}};
  },
};

try {
  const {page,context,errors,seen} = await staffPage(browser,{
    tab:'wh-dubai',width:390,overrides,
    beforeNavigate:p=>p.addInitScript(()=>sessionStorage.setItem('gcSections:wh:query:dubai:','another-login')),
  });
  page.setDefaultTimeout(9500);
  const q = page.locator('[data-wh-q]'), rows = page.locator('#whResults tr[data-item]');
  const ids = () => rows.evaluateAll(nodes=>nodes.map(el=>el.dataset.item));
  const check = async (text, expected) => {
    await q.fill(text);
    assert.deepEqual(await ids(),expected,text);
    assert.ok(await q.evaluate(node=>document.activeElement===node));
  };
  const noClip = async () => assert.deepEqual(await page.evaluate(()=>
    [...document.querySelectorAll('html,#view,.gcs-stock-field,.gcs-stock-count,.gcs-kpi .kpi,.gl-record-wrap,.gl-record-table td')]
      .filter(el=>el.clientWidth && el.scrollWidth>el.clientWidth+1).map(el=>[el.className,el.clientWidth,el.scrollWidth])
  ),[]);
  await q.waitFor();
  assert.equal(await q.inputValue(),'');
  assert.deepEqual(calls.map(c=>[c.after,c.line]),[[null,null],[null,'row-102'],['d1',null]]);
  assert.equal(await rows.count(),50);
  assert.equal(await page.locator('[data-wh-count]').innerText(),'106 / 106');
  await page.click('[data-wh-more]');
  assert.equal(await rows.count(),100);
  assert.equal(await page.locator('.gcs-wh-load').count(),1);
  await page.click('[data-wh-more]');
  assert.equal(await rows.count(),106);
  assert.equal(new Set(await ids()).size,106);
  assert.equal(await page.locator('.gcs-wh-load').count(),2);
  assert.ok(await page.locator('[data-wh-more]').isHidden());
  await check('كەريم',['i1','far']); // same name on two different customer codes
  for (const text of ['GC-244','gc ٢٤٤','G.C—۰۲۴۴','\u200fGC‑244','244']) await check(text,['i1']);
  await q.blur();
  assert.deepEqual(await ids(),['i1']);
  await check('gc-2441',['other']);
  await check('GC-9988',[]);
  await page.locator('#whResults .gcs-empty').waitFor();
  await check('62',['far']);
  await check('shoes',['far']);
  await check('GC-9898',['far']);
  await q.fill('dxb-air-٥٤');
  assert.equal(await page.locator('[data-wh-count]').innerText(),'105 / 106');
  await page.click('[data-wh-clear]');
  assert.equal(await q.inputValue(),'');
  assert.equal(await rows.count(),50);
  await check('GC-244',['i1']);
  for (const lang of ['en','ar','ckb']) {
    await setSiteLanguage(page,lang);
    assert.deepEqual(await ids(),['i1']);
    assert.equal(await q.inputValue(),'GC-244');
    assert.equal(await page.locator('[data-wh-clear]').getAttribute('aria-label'),
      {en:'Clear search',ar:'مسح البحث',ckb:'پاککردنەوەی گەڕان'}[lang]);
    assert.match(await page.locator('.gcs-stock-count').innerText(),
      {en:/Matching rows/,ar:/الصفوف المطابقة/,ckb:/ڕیزی دۆزراوە/}[lang]);
    for (const width of [320,390,768,1280,1440]) {
      await page.setViewportSize({width,height:844});
      await noClip();
    }
    await page.setViewportSize({width:390,height:844});
    for (const btn of ['[data-wh-clear]','[data-open-load]','[data-receive-load]']) {
      assert.ok((await page.locator(btn).first().boundingBox()).height>=44,btn);
    }
  }
  assert.equal(calls.length,3,'input, blur, clearing, paging and language changes must not reload inventory');
  assert.ok(await page.evaluate(()=>Object.keys(sessionStorage).every(k=>!k.includes('wh:query:'))));
  await page.click('[data-sec-reload]');
  await q.waitFor();
  assert.equal(await q.inputValue(),'GC-244');
  assert.deepEqual(await ids(),['i1']);
  assert.equal(calls.length,6);

  await page.click('[data-wv="receipts"]');
  const history = page.locator('#warehouseSearch'), labels = page.locator('#gcReceiptLabelStudioBtn');
  await history.fill('hidden-term');
  assert.ok(await labels.isDisabled());
  await history.fill('B-456');
  assert.match(await page.innerText('#warehouseCards'),/GC-2441/);
  await history.fill('gc ٢٤٤');
  assert.match(await page.innerText('#warehouseCards'),/B-123/);
  assert.doesNotMatch(await page.innerText('#warehouseCards'),/GC-2441|B-456|B-OUT/);
  await labels.click();
  await page.locator('#gcRlRecords [data-gc-rl-record]').first().waitFor();
  assert.equal(await page.locator('#gcRlRecords [data-gc-rl-record]').count(),1);
  assert.doesNotMatch(await page.innerText('#gcRlRecords'),/GC-2441|B-456|B-OUT/);
  await page.keyboard.press('Escape');
  assert.equal(writes.length,0);
  await page.click('#newReceipt');
  const form=page.locator('#receiptForm');
  await form.locator('[name=customer_code]').fill('gc ٢٤٤');
  await form.locator('[name=total_packages]').fill('7');
  await form.locator('[name=photos]').setInputFiles({
    name:'fixture.png',mimeType:'image/png',
    buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRkAAAAAASUVORK5CYII=','base64'),
  });
  for (let failure=1; failure<=2; failure++) {
    await page.click('#saveReceipt');
    await page.locator('#saveReceipt:not([disabled])').waitFor();
    assert.equal(writes.length,failure);
    assert.equal(await form.locator('[name=customer_code]').inputValue(),'GC-244');
    assert.equal(await form.locator('[name=photos]').evaluate(e=>e.files.length),1);
    assert.match(await page.innerText('#gcToast'),/پشتڕاست نەکرایەوە/);
  }
  await page.click('#saveReceipt');
  await form.waitFor({state:'detached'});
  await page.locator('[data-warehouse-history=dubai] #warehouseCards').waitFor();
  assert.equal(writes.length,3);
  assert.equal(new Set(writes.map(w=>w.idempotency_key)).size,1);
  assert.ok(writes.every(w=>w.idempotency_key && w.gc_code==='GC-244' && w.carton_count===7 && w.location==='Dubai'));
  assert.doesNotMatch(await page.innerText('#warehouseCards'),/B-OUT/);
  await page.click('[data-wv="stock"]');
  await q.waitFor();
  assert.deepEqual(await ids(),['i1']);

  for (const mode of ['wrong-origin','missing','stalled','duplicate']) {
    fault=mode;
    await page.click('[data-sec-reload]');
    await page.locator('#view [data-retry]').waitFor();
    assert.equal(await rows.count(),0);
    assert.equal(await page.locator('.gcs-kpi').count(),0);
    fault='';
    await page.click('#view [data-retry]');
    await q.waitFor();
    assert.deepEqual(await ids(),['i1']);
  }
  const before = calls.length;
  await page.evaluate(()=>{void window.gcStaffLoadTab('wh-erbil')});
  await page.click('[data-warehouse-origin="dubai"]');
  await q.waitFor();
  assert.equal(calls.length,before+1);
  assert.equal(await q.inputValue(),'');
  assert.deepEqual((await ids()).sort(),['i1','i2']);
  assert.equal(await page.locator('.gcs-kpi .kpi strong').nth(3).innerText(),'1');
  assert.equal(await page.locator('.gcs-shared').count(),1);
  assert.equal(await page.locator('[data-receive-load]').count(),0);
  assert.equal(await page.locator('.gcs-onway [data-open-load]').count(),1);
  await setSiteLanguage(page,'en');
  assert.match(await page.locator('.gcs-shared').innerText(),/Shared carton/);
  assert.doesNotMatch(await page.innerText('#whResults'),/NaN|undefined|Invalid Date|Unpaid/);
  await noClip();
  assert.ok(!seen.some(req=>req.startsWith('POST ') && req.includes('cargo-loads')));
  assert.equal(seen.filter(req=>req.startsWith('POST ') && req.includes('warehouse-receiving')).length,writes.length);
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('Warehouse stock passed: exact GC, three languages, responsive results, pagination, retry, shared cartons and receipt print isolation.');
} finally {
  await browser.close();
}
