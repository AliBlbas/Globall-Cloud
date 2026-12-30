// Only synthetic parcels. No storage operations or live business data.
import assert from 'node:assert/strict';
import {launchStaffBrowser,staffPage,setSiteLanguage} from './harness/staff-page.mjs';
import {cargoLoadsMock} from './harness/mock-supabase.mjs';

const loadId='7a1f0000-0000-4000-8000-000000000054', itemId='7a1f0000-0000-4000-8000-000000000254';
const revision='2026-12-28T09:10:11.012345+00:00';
const row=n=>({id:'7c100000-0000-4000-8000-'+String(n).padStart(12,'0'),tracking_number:'TST'+String(300583741000+n),
  item_id:itemId,load_id:loadId,kind:'carrier',carrier:'Fixture',received_on:'2026-12-28'});
let parcels=Array.from({length:32},(_,i)=>row(i+1)), stamp=revision, boxes=0, pieces=32;
let phase='receiving',readOnly=false,reply='ok',writes=[];
function fixture(url,request) {
  if(request.method()==='POST') {
    const body=request.postDataJSON(), a=body.data;
    writes.push(body);
    if(reply==='uncertain')return {ok:true,removed_id:row(2).id};
    const match=parcels.find(p=>p.id===a.parcel_id && p.tracking_number===a.tracking_number);
    if(body.action==='replace_tracking'&&match&&stamp===a.expected_updated_at){
      match.tracking_number=a.replacement;
      stamp='2026-12-28T10:14:34.65432'+writes.length+'+00:00';
      return {ok:true,replaced_id:a.parcel_id,tracking_number:a.replacement,previous:a.tracking_number,item_id:itemId,load_id:loadId,boxes,pieces};
    }
    if(body.action!=='remove_tracking'||!match||stamp!==a.expected_updated_at)return {ok:false};
    parcels=parcels.filter(p=>p!==match);
    stamp='2026-12-28T10:12:34.65432'+writes.length+'+00:00';
    if(a.adjust==='boxes')boxes--;
    if(a.adjust==='pieces')pieces--;
    return {ok:true,removed_id:a.parcel_id,tracking_number:a.tracking_number,item_id:itemId,load_id:loadId,boxes,pieces};
  }
  const res=cargoLoadsMock(url,request), view=url.searchParams.get('view');
  if(view!=='load'&&view!=='item')return res;
  const load={...res.load,id:loadId,load_code:'D-01',origin:'dubai',status:phase,mode:'land',billing_unit:'kg',lines:1,
    boxes,pieces,customers:1,shipped_at:phase==='shipped'?revision:null,arrived_at:null,closed_at:null,arrived_lines:0};
  const can={...res.can,origins:readOnly?['china']:['dubai']};
  const item={...(res.item||res.items[0]),id:itemId,load_id:loadId,updated_at:stamp,gc_code:'GC-1005',customer_label:'نموونە',
    boxes,pieces,dubai_photo_count:3,erbil_arrived_at:null,delivered_at:null,weight_kg:null,amount_usd:null};
  return view==='item' ? {...res,load,item,can,parcels,sticker_set:null,erbil_photos:[],labels:{room:0,extra:0}}
    : {...res,load,can,items:[item],summary:{total:{...load,unweighed:1},types:[]}};
}

const browser=await launchStaffBrowser();
try {
  const {page:p,errors}=await staffPage(browser,{tab:'loads-dubai',width:390,overrides:{'fn:cargo-loads':fixture}});
  p.setDefaultTimeout(9500);
  const modal=p.locator('#glModal'), list=modal.locator('.gl-parcels'), button=modal.locator('[data-track-manage]');
  const dialog=modal.locator('.gl-track-dialog'), choose=dialog.locator('[data-track-pick]');
  const approve=dialog.locator('[data-track-confirm]'), checkbox=dialog.locator('[data-track-adjust]');
  const cancel=dialog.locator('[data-track-cancel]');
  const proof=async name=>{ if(process.env.GC_PROOF) await p.screenshot({path:process.env.GC_PROOF+'-'+name+'.png'}); };
  const fits=async()=>assert.deepEqual(await p.evaluate(()=>Array.from(document.querySelectorAll(
    'html,.gl-modal-body,.gl-parcels,.gl-track-dialog,.gl-track-dialog button,.gl-track-number,.gl-track-list'
  )).filter(n=>n.scrollWidth>n.clientWidth+2).map(n=>n.className)),[]);
  const open=async()=>{
    await p.waitForFunction(()=>window.gcCargoKit?.state.can?.money);
    await p.evaluate(id=>{void window.gcCargoKit.openLoad(id)},loadId);
    await p.waitForSelector('[data-open="'+itemId+'"]');
    await p.locator('[data-open="'+itemId+'"]').first().click();
    await list.waitFor();
  };
  const close=()=>modal.locator('.modal-head [data-close]').click();
  const detail=async()=>{
    await p.evaluate(id=>{void window.gcCargoKit.openItem(id)},itemId);
    await list.waitFor();
  };
  const select=async n=>{await button.click();await choose.filter({hasText:row(n).tracking_number}).click();};
  const remove=dialog.locator('[data-track-remove]');
  const pick=async n=>{await select(n);await remove.click();};
  const replace=async n=>{await select(n);await dialog.locator('[data-track-replace]').click();};
  const next=dialog.locator('[data-track-next]'), review=dialog.locator('[data-track-review]');
  const scan=dialog.locator('[data-track-camera]'), note=dialog.locator('[data-track-note]');
  const exit=async()=>{await cancel.click();await dialog.waitFor({state:'detached'});};
  const theme=async value=>{
    await p.evaluate(t=>{
      if(document.documentElement.dataset.gcTheme!==t)document.querySelector('button[data-staff-theme]').click();
    },value);
    await p.waitForFunction(t=>document.documentElement.dataset.gcTheme===t,value);
  };
  try {
    await open();
    assert.equal(await list.locator('.pill').count(),32);
    await fits();
    await replace(21);
    await fits();
    assert.equal(await checkbox.count(),0);
    assert.equal(await approve.count(),0);
    for(const invalid of ['','GC-1005','GCN-AABBCCDD-C001','GCBIN:1:DUBAI:B:END','M123456789012',row(21).tracking_number,row(2).tracking_number,'A'.repeat(61)]){
      await next.fill(invalid);await review.click();
      assert.equal(await approve.count(),0);
      assert.equal(await dialog.locator('.gl-track-warning').count(),1);
    }
    await next.fill('JTE٣٠٠١٢٣٤٥٦٧٨٩');
    await next.press('Enter');
    assert.equal(await next.inputValue(),'JTE300123456789');
    assert.equal(await approve.count(),0);
    await review.click();
    assert.deepEqual(await dialog.locator('.gl-track-number').allTextContents(),[row(21).tracking_number,'JTE300123456789']);
    await fits();
    await exit();
    assert.equal(writes.length,0);
    assert.ok((await button.boundingBox()).height>=44);
    await proof('list');
    await button.click();
    await choose.first().waitFor();
    assert.equal(await choose.count(),32);
    assert.ok((await choose.first().boundingBox()).height>=44);
    const search=dialog.locator('input[type="search"]');
    await search.fill('NOT-FOUND');
    await dialog.locator('[data-track-empty]').waitFor();
    await search.fill('١٠١٥');
    assert.equal(await dialog.locator('[data-track-pick]:visible').count(),1);
    await search.press('Enter');
    assert.equal(writes.length,0);
    await proof('search');
    await choose.filter({hasText:row(15).tracking_number}).click();
    await fits();
    await remove.click();
    assert.equal(await dialog.locator('.gl-track-number').textContent(),row(15).tracking_number);
    assert.match(await dialog.textContent(),/GC-1005/);
    assert.equal(await checkbox.isChecked(),false);
    assert.match(await dialog.textContent(),/32 → 31/);
    await fits();
    await proof('confirm');
    await p.keyboard.press('Escape');
    await dialog.waitFor({state:'detached'});
    await list.waitFor();
    await pick(14);
    await exit();
    assert.equal(writes.length,0);
    await pick(15);
    await checkbox.check();
    await approve.evaluate(b=>{b.click();b.click();});
    await dialog.waitFor({state:'detached'});
    await list.waitFor();
    assert.deepEqual(writes,[{action:'remove_tracking',data:{item_id:itemId,load_id:loadId,parcel_id:row(15).id,
      tracking_number:row(15).tracking_number,expected_updated_at:revision,adjust:'pieces'}}]);
    assert.equal(pieces,31);
    assert.deepEqual(await list.locator('.pill').allTextContents(),parcels.map(o=>o.tracking_number));
    assert.equal(await modal.locator('.gl-gallery img').count(),3);
    await p.reload();
    await open();
    assert.equal(await list.locator('.pill').count(),31);
    assert.ok(!(await list.textContent()).includes(row(15).tracking_number));
    await pick(16);
    await approve.click();
    await dialog.waitFor({state:'detached'});
    await list.waitFor();
    assert.equal(writes[1].data.adjust,'none');
    assert.equal(pieces,31);
    assert.equal(parcels.length,30);
    reply='uncertain';
    await pick(17);
    assert.equal(await checkbox.count(),0);
    await approve.click();
    await approve.filter({hasText:'نوێکردنەوەی لیستی پارسێلەکان'}).waitFor();
    await approve.click();
    await dialog.waitFor({state:'detached'});
    await list.waitFor();
    assert.equal(writes.length,3,'unconfirmed receipt can only refresh');
    assert.ok((await list.textContent()).includes(row(17).tracking_number));
    await close();
    reply='ok';
    parcels=[row(1),row(2)];
    boxes=2; pieces=0;
    await theme('light');
    await p.setViewportSize({width:320,height:568});
    await detail();
    await pick(1);
    await fits();
    await proof('cartons-light');
    assert.equal(await dialog.evaluate(d=>getComputedStyle(d.querySelector('label')).color===getComputedStyle(d).color),true);
    await checkbox.check();
    await approve.click();
    await dialog.waitFor({state:'detached'});
    await list.waitFor();
    assert.equal(writes[3].data.adjust,'boxes');
    assert.equal(boxes,1);
    await pick(2);
    assert.equal(await checkbox.count(),0,'the last carton stays on the goods line');
    // The parcel was loaded by a colleague after the detail view was opened.
    let conflicts=0;
    const conflictRoute=route=>{
      if(route.request().method()!=='POST')return route.fallback();
      conflicts++;
      const code=route.request().postDataJSON().action==='replace_tracking'?'tracking_taken':'tracking_locked';
      return route.fulfill({status:409,headers:{'access-control-allow-origin':'*'},json:{error:'Locked',code}});
    };
    await p.route('**/functions/v1/cargo-loads',conflictRoute);
    await approve.click();
    await dialog.locator('[data-track-note]').filter({hasText:'پارسێلە پارێزراوە'}).waitFor();
    await approve.click();
    await dialog.waitFor({state:'detached'});
    await list.waitFor();
    assert.equal(conflicts,1);
    assert.equal(await list.locator('.pill').count(),1);
    await replace(2);
    await next.fill('JTE300125678901');await review.click();await approve.click();
    await note.filter({hasText:'بەردەست نییە'}).waitFor();
    await approve.click();
    await dialog.waitFor({state:'detached'});await list.waitFor();
    assert.equal(conflicts,2);
    await p.unroute('**/functions/v1/cargo-loads',conflictRoute);
    reply='uncertain';
    await replace(2);
    await next.fill('JTE300125678901');await review.click();await approve.click();
    await approve.filter({hasText:'نوێکردنەوەی لیستی پارسێلەکان'}).waitFor();
    await approve.click();
    await dialog.waitFor({state:'detached'});await list.waitFor();
    assert.equal(writes.length,5);
    assert.equal(parcels[0].tracking_number,row(2).tracking_number);
    reply='ok';
    const correctStamp=stamp;
    await replace(2);
    await p.evaluate(()=>{
      window.gcLabelReader.live=async opts=>{
        const el=document.createElement('div');opts.host.append(el);
        window.injectTracking=opts.onCode;
        return {el,stop(){el.remove();opts.onClose()}};
      };
    });
    await scan.click();
    await p.evaluate(()=>window.injectTracking('JTE300125678901',{gcCodes:['GC-3333']}));
    assert.equal(await next.inputValue(),'');
    assert.match(await note.innerText(),/کڕیار/);
    await scan.click();
    await p.evaluate(()=>window.injectTracking('JTE300125678901',{gcCodes:['GC-1005'],format:'code_128'}));
    assert.equal(await next.inputValue(),'JTE300125678901');
    await fits();
    assert.equal(writes.length,5,'a camera read has no write authority');
    await review.click();
    await fits();await proof('replacement-320');
    await approve.evaluate(b=>{b.click();b.click()});
    await dialog.waitFor({state:'detached'});await list.waitFor();
    assert.equal(writes.length,6);
    assert.deepEqual(writes.at(-1),{action:'replace_tracking',data:{load_id:loadId,item_id:itemId,parcel_id:row(2).id,
      expected_updated_at:correctStamp,tracking_number:row(2).tracking_number,replacement:'JTE300125678901'}});
    assert.equal(boxes,1);assert.equal(pieces,0);
    assert.deepEqual(parcels,[{...row(2),tracking_number:'JTE300125678901'}]);
    assert.equal(await list.locator('.pill').textContent(),'JTE300125678901');
    assert.equal(await modal.locator('.gl-gallery img').count(),3);
    await close();
    await theme('dark');
    const packed={...row(3),packed_code:'GC-1005-000000000AAA-C001',packed_carton_id:row(8).id,packed_count:1};
    const delivered={...row(4),delivered_at:revision}, scanned={...row(5),erbil_scanned_at:revision};
    const long={...row(88),tracking_number:'TEST'+'9'.repeat(56)};
    parcels=[row(1),long,packed,delivered,scanned];
    for (const [lang,width,title] of [['ar',320,'تصحيح التتبع'],['en',1280,'Correct tracking'],['ckb',390,'چاککردنی تراکینگ']]) {
      await p.setViewportSize({width,height:844});
      await setSiteLanguage(p,lang);
      await detail();
      await button.filter({hasText:title}).waitFor();
      await fits();
      await button.click();
      assert.equal(await choose.count(),2);
      await fits();
      await choose.last().click();
      await fits();
      await remove.click();
      await fits();
      assert.equal(await dialog.locator('.gl-track-number').textContent(),long.tracking_number);
      await proof('long-'+lang);
      await exit();
      await replace(1);
      await fits();
      await next.pressSequentially('JTE300584331104');
      await next.press('Tab');
      await review.click();
      await approve.filter({hasText:{ar:'تأكيد التغيير',en:'Confirm replacement',ckb:'ژمارەکە بگۆڕە'}[lang]}).waitFor();
      await fits();await proof('replace-'+lang);
      await exit();
      await close();
    }
    for(const state of ['shipped','readonly','protected']){
      phase=state==='shipped'?'shipped':'receiving';
      readOnly=state==='readonly';
      if(state==='protected')parcels=[packed,delivered,scanned];
      await detail();
      assert.equal(await button.count(),0,state);
      await close();
    }
    assert.deepEqual(errors,[]);
    console.log('Saved tracking numbers: selection, search, cancellation, correction, reload, stale receipt, protected parcels, roles and layouts passed.');
  } catch(error) {
    await proof('failure');
    throw error;
  }
} finally {await browser.close();}
