// The staff harness blocks writes to the live system. Everything below is synthetic.
import assert from 'node:assert/strict';
import {launchStaffBrowser,staffPage} from './harness/staff-page.mjs';
import {cargoLoadsMock} from './harness/mock-supabase.mjs';

const browser=await launchStaffBrowser();
const A='7a1f0000-0000-4000-8000-000000000053', I='7a1f0000-0000-4000-8011-000000000001';
const box='GC-340-123456789ABC-C001', inner='JTE30000000001', version='4'.repeat(64);
const receipts=[], seen=[], when='2026-12-20T23:00:00Z';
const line={item_id:I,version,item_type:'SHEIN',gc_code:'GC-340',customer_label:'Sample <img src=x>',scannable:true};
const rows=Array.from({length:27},(_,n)=>({...line,kind:n?'carrier':'packed',tracking:n?'JTE-'+String(n).padStart(9,'0'):box,
  loaded_at:when,members:n?1:7,registered:27,scanned:0,expected:27}));
let drop=false;
function fixture(url,req){
  const out=cargoLoadsMock(url,req);
  const load=out.loads?.find(x=>x.id===A)||out.load;
  if(load?.id===A)Object.assign(load,{cartons_expected:27,cartons_registered:27,cartons_in_erbil:0,
    receipt_status:'waiting',carton_lines_unknown:0,status:'arrived'});
  return out;
}
try{
  const {page:p,errors}=await staffPage(browser,{tab:'loads-erbil',width:390,overrides:{'fn:cargo-loads':fixture}});
  p.setDefaultTimeout(10000);
  await p.route('**/functions/v1/cargo-loads**',async r=>{
    const req=r.request();
    if(req.method()!=='POST'||!req.headers()['content-type']?.includes('json'))return r.fallback();
    const {action,data}=req.postDataJSON();
    const respond=(status,json)=>r.fulfill({status,json,headers:{'access-control-allow-origin':'*'}});
    if(action==='receipt_manifest'){
      seen.push(data);
      if(drop){drop=false;return respond(503,{error:'unavailable'});}
      const subset=data.tab==='find'?rows.filter(row=>(data.find===inner&&row.tracking===box)||row.tracking.includes(data.find))
        :data.tab==='issues'?[{...line,issue:'extra',registered:25,boxes:1,pieces:24,scanned:1}]:
        rows.filter(row=>!!row.stamp===(data.tab==='received'));
      return respond(200,{ok:true,board:{...data,expected:27,scanned:rows.filter(r=>r.stamp).length,
        registered:27,issues:1,unknown:0,unlabelled:0,total:subset.length,load_id:A,load_code:'53',
        units:{carriers:26,cartons:1,inside:7,stickers:0},focus:data.item_id?line:null,rows:subset.slice(data.skip,data.skip+25)}});
    }
    receipts.push({action,data});
    if(action!=='erbil_scan_line'||data.item_id!==I||data.load_id!==A||data.version!==version)return respond(400,{});
    if(data.tracking!==box)return respond(409,{error:'Not on the selected receipt line.',code:'wrong_receipt_line'});
    rows[0].stamp=when;rows[0].operator='Operator 1';
    return respond(200,{ok:true,item:{...line,id:I},load:{id:A,load_code:'53'},
      scan:{tracking_number:box,first_scan:true,kind:'packed',parcel_count:7},
      cartons:{in_erbil:1,expected:27,registered:27,missing:26},load_cartons:{in_erbil:1,expected:27,missing:26,lines:1,lines_complete:0}});
  });
  await p.locator('[data-eb="arrived"]').click();
  await p.locator('tr[data-load="'+A+'"] .gl-view-load').click();
  const open=p.locator('[data-open-receipts]');
  await open.click();
  const list=p.locator('[data-receipt-list]:not([aria-busy])'), row=list.locator('[data-rx-row]');
  await row.first().waitFor();
  assert.equal(await row.count(),25);
  const shot=async name=>{if(process.env.GC_RECEIPT_SHOTS)await p.screenshot({path:process.env.GC_RECEIPT_SHOTS+'/'+name+'.png'})};
  for(const [lang,width] of [['ckb',390],['ar',320],['en',1280],['en',320]]){
    await p.evaluate(l=>window.GCLocale.set(l),lang);
    await p.setViewportSize({width,height:844});
    await p.waitForTimeout(120);
    const content=await list.innerText();
    if(lang==='en')assert.doesNotMatch(content,/[\u0600-\u06ff]/);
    if(lang==='ar')assert.doesNotMatch(content,/[ڵڕێەکۆگ]/);
    assert.equal(await list.locator('img').count(),0);
    assert.deepEqual(await p.locator('#glModal .gl-modal,#glModal .gl-modal-body,.gcrx,.gcrx-row,.gcrx button')
      .evaluateAll(els=>els.filter(x=>x.clientWidth&&x.scrollWidth>x.clientWidth+2).map(x=>[x.className,x.scrollWidth,x.clientWidth]).slice(0,4)),[]);
    await shot('receive-'+lang+width);
  }
  await list.locator('[data-rx-page="1"]').click();
  await list.locator('[data-rx-page="-1"]').waitFor();
  assert.equal(await row.count(),2);
  await list.locator('[data-rx-tab=issues]').click();
  await list.locator('.gcrx-note').waitFor();
  assert.match(await list.innerText(),/More labels/);
  await list.locator('[data-rx-tab=received]').click();
  await list.locator('.gcrx-empty').waitFor();
  const search=async code=>{
    await list.locator('input').fill(code);
    await list.locator('input').press('Enter');
    await list.waitFor();
  };
  await search('NONEXISTENT');
  assert.match(await list.innerText(),/No matching/);
  await search(inner);
  await row.first().waitFor();
  assert.equal(await row.count(),1);
  assert.match(await row.innerText(),/GC-340-123456789ABC-C001/);
  assert.equal(receipts.length,0);
  await row.locator('[data-rx-open]').click();
  await list.locator('[data-rx-all]').waitFor();
  assert.equal(seen.at(-1).item_id,I);
  await list.locator('[data-rx-start=focus]').click();
  assert.match(await p.locator('[data-rx-locked]').innerText(),/GC-340/);
  const scan=async tracking=>{
    const field=p.locator('#gcoScanCode');await field.fill(tracking);await field.press('Enter');
  };
  await scan('JTE99999999999');
  await p.locator('[data-result] .bad').waitFor();
  assert.equal(await p.locator('.gc-lr-review').count(),0);
  assert.equal(await p.locator('[data-log] li.bad').count(),1);
  await scan(box);
  await p.locator('[data-result] .ok').waitFor();
  assert.ok(receipts.every(r=>r.action==='erbil_scan_line'&&r.data.item_id===I&&r.data.version===version));
  assert.equal(receipts.length,2);
  await p.locator('[data-rx-back]').click();
  await list.locator('[data-rx-tab=received]').click();
  await list.locator('.gcrx-done').waitFor();
  assert.match(await row.innerText(),/Operator 1/);
  drop=true;
  await list.locator('[data-rx-refresh]').click();
  await list.locator('[data-rx-status] button').waitFor();
  assert.equal(await row.count(),0);
  await list.locator('[data-rx-status] button').click();
  await list.locator('.gcrx-done').waitFor();
  assert.deepEqual(errors,[]);
  console.log('Erbil receipt list and line scan passed in three languages. Search, paging, errors, selection, outer label and wrong customer verified.');
}finally{await browser.close()}
