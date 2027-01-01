// Exercise the production dashboard, scanner, encrypted drafts and final review.
// The only network endpoints here are the local build and synthetic fixtures.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage, setSiteLanguage } from './harness/staff-page.mjs';
import { cargoLoadsMock } from './harness/mock-supabase.mjs';

const load={id:'7a1f0000-0000-4000-8000-000000000054',load_code:'54',origin:'dubai',mode:'land',status:'receiving'};
const other={...load,id:'7a1f0000-0000-4000-8000-000000000055',load_code:'55',mode:'air'};
const customer={id:'00000000-0000-4000-8000-000000000340',gc_code:'GC-340',name:'Example',has_account:true,is_active:true};
const item={id:'00000000-0000-4000-8000-000000000713',load_id:load.id,directory_customer_id:customer.id,
  gc_code:customer.gc_code,customer_label:customer.name,item_type:'SHEIN',boxes:1,pieces:2,updated_at:'v1'};
const codes=['JTE300000003001','JTE300000003002','JTE300000003003','JTE300000003004'];
const field=(body,name)=>body.match(new RegExp('name="'+name+'"\\r\\n\\r\\n([^\\r]*)\\r\\n'))?.[1];
const received=[],reads=[],approved=[],edits=[],problems=[];
let available=2, issue='', rejectOnce=false, rejected=0, version=1, access=true;
const revision=()=>{ item.updated_at='v'+ ++version; };
const key=()=>version.toString(16).padStart(64,'0');
const overrides={'fn:cargo-loads':(url,req)=>{
  const view=url.searchParams.get('view');
  if (view==='customer') return {ok:true,customer};
  if (view==='loads') {
    const result=cargoLoadsMock(url,req);
    const loads=[load,other].slice(0,available).map(l=>({...result.loads[0],...l}));
    return {...result,can:{...result.can,origins:access ? ['dubai','china']:['china']},
      loads:[...loads,{...other,id:'00000000-0000-4000-8000-000000000932',origin:'china'},result.loads[1]]};
  }
  if (req.method()==='POST') {
    if (req.headers()['content-type']?.startsWith('multipart/')) {
      const body=req.postData();
      received.push(Object.fromEntries(['tracking_number','gc_code','expected_customer_id','load_id','session','pieces','boxes'].map(k=>[k,field(body,k)])));
      item.pieces++; revision();
      return {ok:true,item,customer,load};
    }
    const {action,data}=req.postDataJSON();
    if (action==='split_units') {
      edits.push(data);
      if (data.expected_updated_at!==item.updated_at || data.boxes+data.pieces!==item.boxes+item.pieces) problems.push('stale split');
      Object.assign(item,{boxes:data.boxes,pieces:data.pieces}); revision();
      return {ok:true,item,load};
    }
    if (['review_receive','receive_summary'].includes(action)) {
      if (action==='review_receive') reads.push(data);
      else {
        if (data.review_key!==key()) problems.push('wrong review key');
        approved.push(data);
      }
      const result={ok:true,item:{...item},customer:{...customer},load:{...load},parcels:data.trackings.length,
        photo_trackings:[],review_key:key()};
      if (action==='receive_summary') return {...result,notification:{linked:true,queued:true},whatsapp_text:'Test GC-340'};
      if (data.trackings.length===1000) {
        result.photo_trackings=data.trackings;
        result.item.boxes=0; result.item.pieces=1000;
      }
      if (issue==='name') result.customer.gc_code='GC-3400';
      if (issue==='identity') result.customer.id=result.item.directory_customer_id='changed';
      if (issue==='photos') result.photo_trackings=[data.trackings[0]];
      if (issue==='count') result.parcels--;
      if (issue==='load') result.load.status='departed';
      return result;
    }
  }
  return cargoLoadsMock(url,req);
}};
const browser=await launchStaffBrowser();
try {
  const {page,errors}=await staffPage(browser,{tab:'overview',overrides,width:390});
  page.setDefaultTimeout(11000);
  const board=page.locator('.ws-board [data-ws-dubai]');
  const pending=page.locator('.ws-board [data-op=pending]');
  const q=selector=>page.locator('#glModal').locator(selector);
  const home=()=>page.goto('/staff-os-v5.html?tab=overview');
  const close=()=>q('.modal-head [data-close]').click();
  const ready=()=>q('[data-confirm-review]:enabled').waitFor();
  const shot=async name=>{
    const overflow=await page.evaluate(()=>[...document.querySelectorAll('.gcb-review, .gcb-check-card, .gl-modal, .ws-dubai')]
      .filter(el=>el.offsetWidth && el.scrollWidth>el.clientWidth+2).map(el=>[el.className,el.scrollWidth-el.clientWidth]));
    assert.deepEqual(overflow,[],name);
    if (process.env.TEST_ARTIFACTS) await page.screenshot({path:process.env.TEST_ARTIFACTS+'/'+process.env.GC_BROWSER_ENGINE+'-'+name+'.png'});
  };
  const scan=async (value,n)=>{
    await q('#gcbCode:enabled').fill(value);
    await q('#gcbCode').press('Enter');
    await page.waitForFunction(n=>Number(document.querySelector('#glModal [data-count]')?.textContent)===n,n);
  };
  const metrics=async (...values)=>{
    const read=[];
    for (const k of ['parcels','photos','trackings','duplicates','boxes','pieces']) read.push(Number(await q('[data-review-'+k+']').textContent()));
    assert.deepEqual(read,values);
  };
  await page.route('**/functions/v1/cargo-loads**',async route=>{
    const req=route.request();
    if (!rejectOnce || req.method()!=='POST' || !req.headers()['content-type']?.includes('json') ||
        req.postDataJSON().action!=='receive_summary') return route.fallback();
    rejectOnce=false; rejected++; revision();
    return route.fulfill({status:409,headers:{'access-control-allow-origin':'*'},json:{error:'Review again.',code:'scan_changed'}});
  });
  await board.waitFor();
  await shot('dubai-dashboard');
  await board.click();
  await q('[data-dubai-load]').first().waitFor();
  assert.equal(await q('[data-dubai-load]').count(),2);
  await q('[data-dubai-load]').filter({hasText:'54'}).click();
  await q('#gcbGc').fill(customer.gc_code);
  await q('#gcbType').fill('SHEIN');
  await q('#gcbCode:enabled').waitFor();
  assert.ok(await q('[data-finish]').isDisabled(),'an empty scan cannot be finalized');
  await scan(codes[0],1);
  await scan(codes[1],2);
  await scan(codes[0],2);
  await shot('dubai-working');
  assert.ok(await q('[data-current-customer]').isVisible());
  await q('[data-finish]').click(); await ready();
  await metrics(2,0,2,1,1,4);
  assert.equal(approved.length,0);
  await q('[data-review-edit]').click();
  await scan(codes[2],3);
  await q('[data-finish]').click(); await ready();
  await metrics(3,0,3,1,1,5);
  assert.deepEqual(received.map(r=>r.tracking_number),codes.slice(0,3));
  assert.ok(received.every(r=>r.gc_code===customer.gc_code && r.expected_customer_id===customer.id && r.load_id===load.id &&
    r.pieces==='1' && Number(r.boxes)===0 && r.session===received[0].session && r.session.slice(14,18)==='8dba'));
  assert.deepEqual(reads.at(-1).trackings,codes.slice(0,3));
  assert.equal(await q('[data-share]').count(),0);
  console.log('✓ Dubai shortcut filters open loads, locks customer, preserves the session and separates new parcels from line totals');
  for (const [width,lang,title] of [[390,'ckb','پشکنینی کۆتایی'],[320,'ar','المراجعة النهائية'],[430,'en','Final review'],[375,'ckb','پشکنینی کۆتایی']]) {
    await page.setViewportSize({width,height:844});
    await setSiteLanguage(page,lang);
    await q('#glModalTitle').filter({hasText:title}).waitFor();
    await shot('dubai-review-'+width);
  }
  await q('[data-dubai-review] [data-split-line]').click();
  await q('#gcpBoxes').fill('2');
  assert.equal(await q('#gcpPieces').inputValue(),'4');
  await q('[data-split-form] button').click(); await ready();
  await metrics(3,0,3,1,2,4);
  assert.equal(edits.length,1);
  await q('[data-save-review]').click();
  await page.locator('#glModal').waitFor({state:'detached'});
  await home(); await pending.click(); await q('[data-open-review]').click(); await ready();
  await metrics(3,0,3,1,2,4);
  await page.keyboard.press('Escape');
  await page.locator('#glModal').waitFor({state:'detached'});
  await pending.click(); await q('[data-open-review]').click(); await ready(); await close();
  await page.locator('#glModal').waitFor({state:'detached'});
  assert.equal(approved.length,0);
  assert.equal(received.length,3);
  console.log('✓ Final split, save, reload, Escape and X preserve an encrypted draft without notifying customers');
  issue='name';
  await pending.click(); await q('[data-open-review]').click();
  for (const next of ['identity','photos','count','load','']) {
    await q('[data-review-issue]').waitFor();
    assert.equal(await q('[data-confirm-review]:enabled').count(),0,issue);
    issue=next;
    await q('[data-review-reload]').click();
  }
  await ready();
  rejectOnce=true;
  await q('[data-confirm-review]').click();
  await q('[data-review-issue]').waitFor();
  assert.equal(approved.length,0); assert.equal(rejected,1);
  await q('[data-review-reload]').click(); await ready();
  await q('[data-confirm-review]').evaluate(b=>{b.click(); b.click();});
  await q('[data-summary] .gcb-done').waitFor();
  assert.equal(approved.length,1);
  assert.deepEqual(approved[0],{...reads.at(-1),review_key:key()});
  assert.equal(await q('[data-summary] [data-share]').count(),1);
  await q('[data-again]').click();
  await q('#gcbGc').waitFor();
  assert.equal(await q('#gcbGc').inputValue(),'');
  await close(); await home();
  await page.locator('.ws-board [data-op=pending][data-pending-count="0"]').waitFor({state:'attached'});
  console.log('✓ Invalid recipients, counts, photos, loads and stale approvals fail closed. Double tap sends one reviewed summary');
  // The backend and the journal have separate pagination and encryption
  // checks. Here, stress the actual review screen without 1,000 write calls.
  await page.evaluate(({load,item,customer})=>{
    if (document.documentElement.dataset.gcTheme!=='light') document.querySelector('button[data-staff-theme]').click();
    const session='d2e55378-5a0b-8dba-90f9-000000001000';
    const rows=Array.from({length:1000},(_,i)=>({owner:window.gcStaffIdentity.id,item:item.id,session,
      form:{load_id:load.id,item_type:item.item_type,gc_code:customer.gc_code,
        tracking_number:'JTE30000000'+String(i+1).padStart(4,'0')},
      dubai:{directoryId:customer.id,photographed:true}}));
    void window.gcCargoOps.resumeDubai(rows,()=>{throw Error('unexpected send');});
  },{load,item,customer});
  await ready(); await metrics(1000,1000,1000,0,0,1000);
  await q('[data-review-codes] summary').click();
  await q('[data-review-image]').first().waitFor();
  assert.equal(await q('[data-review-image]').count(),20);
  await q('[data-review-page="1"]').click();
  assert.equal(await q('[data-review-image]').first().getAttribute('data-review-image'),'JTE300000000021');
  await q('[data-review-find]').fill('jte300000001000');
  assert.equal(await q('[data-review-image]').count(),1);
  assert.equal(await q('[data-review-image]').getAttribute('data-review-image'),'JTE300000001000');
  assert.equal(await page.locator('html').getAttribute('data-gc-theme'),'light');
  await shot('dubai-1000-light');
  await close();
  await page.evaluate(()=>document.querySelector('button[data-staff-theme]').click());
  assert.equal(approved.length,1);
  console.log('✓ A thousand photos stay paged and searchable, including the very last label');

  available=1; await board.click(); await q('#gcbGc').fill(customer.gc_code);
  await scan(codes[3],1); await q('[data-save-scan]:enabled').click();
  await page.locator('#glModal').waitFor({state:'detached'});
  available=0; await home(); await board.click();
  await q('.gcb-choices').waitFor();
  assert.equal(await q('[data-dubai-load]').count(),0);
  await close(); access=false; await home(); await page.locator('.ws-row').first().waitFor();
  assert.equal(await board.count(),0);
  assert.equal(approved.length,1);
  assert.deepEqual(problems,[]); assert.deepEqual(errors,[]);
  console.log('✓ Only one receiving load opens directly. No unsuitable load, automatic WhatsApp share or unauthorized shortcut');
} finally { await browser.close(); }
