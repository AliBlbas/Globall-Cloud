// Shipped UI with synthetic waybills. No customer records, printer jobs or network writes.
import assert from 'node:assert/strict';
import { launchStaffBrowser, openLoad, setSiteLanguage, staffPage } from './harness/staff-page.mjs';
import { cargoLoadsMock } from './harness/mock-supabase.mjs';

const browser=await launchStaffBrowser();
const loadId='7a1f0000-0000-4000-8000-000000000054';
const itemId='7a1f0000-0000-4000-8000-000000000100';
const customer={id:'c0000000-0000-4000-8000-000000000340',gc_code:'GC-340',name:'کڕیاری تاقیکردنەوە'};
const trip={id:loadId,load_code:'54',origin:'dubai',mode:'land',status:'receiving',shipped_at:null,arrived_at:null};
const keys=Array.from({length:7},(_,i)=>'JTE300000000'+String(10+i));
const extra='5000254012345', code='GC-340-3A5F6D70FF01-C001';
const boxId='8a1f0000-0000-4000-8000-000000000901';
const available=[...keys,extra].map((tracking_number,i)=>({
  tracking_number,item_id:i<4?itemId:'7a1f0000-0000-4000-8000-000000000101', item_type:i<4?'SHEIN':'IHERB',
  kind:'carrier',carrier:i===7?'iMile':'J&T',
}));
let sealed=null, attempts=[], opened=[], fault='lost', touched=0;
function fixture(url,req){
  const view=url.searchParams.get('view');
  if(view==='packing') return {ok:true,load:trip,customer,editable:trip.status==='receiving',verified:true,
    available:available.filter(p=>!sealed?.trackings.includes(p.tracking_number)),cartons:sealed?[sealed]:[]};
  const out=cargoLoadsMock(url,req);
  if(!['load','item'].includes(view)) return out;
  const i={...(out.item||out.items[0]),id:itemId,load_id:trip.id,directory_customer_id:customer.id,
    gc_code:customer.gc_code,customer_label:customer.name,item_type:'SHEIN',boxes:sealed?1:4,pieces:4,
    weight_kg:null,amount_usd:null,erbil_arrived_at:null,delivered_at:null,payment_status:'unpaid',
    ...(sealed?{declared_boxes:4,packed_cartons:1,packed_parcels:4,cartons_expected:1}:{}),
  };
  out.load={...out.load,...trip};
  if(view==='load'){out.items=[i];touched++;return out;}
  return {...out,item:i,customer,parcels:available.slice(0,4).map(p=>sealed?
    {...p,packed_code:sealed.code,packed_carton_id:boxId,packed_count:7}:p),
    cartons:{registered:sealed?1:4,expected:sealed?1:4,in_erbil:0,complete:false,missing:sealed?1:4,not_scanned:[]},
    sticker_set:null,dubai_photos:[],erbil_photos:[],delivery_photos:[]};
}
const shots=process.env.GC_RECEIPT_SHOTS;
let page;
try{
  const ctx=await staffPage(browser,{tab:'loads-dubai',width:390,overrides:{'fn:cargo-loads':fixture},beforeNavigate:p=>p.addInitScript(()=>{
    window.tones=[]; window.prints=[];
    // Capture frequencies scheduled on the browser's own Web Audio engine.
    const AC=window.AudioContext||window.webkitAudioContext;
    if(AC) {
      const make=AC.prototype.createOscillator;
      AC.prototype.createOscillator=function(){
        const node=make.call(this),start=node.start.bind(node);
        node.start=(at)=>{ window.tones.push({hz:node.frequency.value,at,type:node.type}); start(at); };
        return node;
      };
    }
    window.print=()=>{
      const sheet=document.querySelector('#gcStickerSheet');
      window.prints.push({labels:sheet.querySelectorAll('article').length,code:sheet.querySelector('.gcs-code')?.innerText,
        count:sheet.querySelector('.gcs-count')?.textContent,qr:!!sheet.querySelector('.gcs-qr svg path'),
        bars:!!sheet.querySelector('.gcs-barsvg rect'),size:sheet.className});
      window.dispatchEvent(new Event('afterprint'));
    };
  })});
  page=ctx.page;
  page.setDefaultTimeout(8000);
  const shot=async name=>{if(shots)await page.screenshot({path:shots+'/'+name+'.png'});};
  const el=s=>page.locator(s);
  const text=async s=>(await el(s).innerText()).trim();
  const button=async s=>el('[data-packing] '+s).click();
  const count=async n=>assert.equal(await text('[data-pack-count]'),n+' / 8');
  const tones=()=>page.evaluate(()=>window.tones.splice(0));
  const success=async()=>{const t=await tones();assert.deepEqual(t.map(x=>x.hz),[1320]);};
  const failure=async()=>{const t=await tones();assert.equal(t.length,2);assert(t[0].hz<700&&t[1].hz<t[0].hz&&t[1].at-t[0].at>0.15);};
  const lang=async code=>{
    await setSiteLanguage(page, code);
    await page.waitForFunction(c=>document.documentElement.lang===c,code);
  };
  const fits=async()=>{
    const bad=await el('.gcp-dialog').evaluate(node=>[node,...node.querySelectorAll('.gcp,.gcp-foot,.gcp-search,.gcp-list,.gcp-row,.gcp-who,.gcp-sealed,.gcp-box,.gcs-label')].filter(x=>x.offsetWidth&&x.scrollWidth>x.clientWidth+3).map(x=>[x.className,x.scrollWidth,x.clientWidth]));
    assert.deepEqual(bad,[]);
  };
  await page.route('**/functions/v1/cargo-loads**',async route=>{
    const req=route.request();
    if(req.method()!=='POST'||!req.headers()['content-type']?.includes('application/json'))return route.fallback();
    const {action,data}=req.postDataJSON();
    const reply=(status,json)=>route.fulfill({status,json,headers:{'access-control-allow-origin':'*'}});
    if(action==='seal_carton'){
      attempts.push(data);
      if(fault==='changed')return reply(409,{error:'The carton or its contents changed. Refresh the list.',code:'pack_changed'});
      const created=!sealed;
      sealed ||= {id:boxId,code,item_id:itemId,parcel_count:data.trackings.length,trackings:data.trackings,
        sealed_at:'2026-12-19T10:00:00Z',received:false};
      if(fault==='lost'){fault='';return reply(503,{error:'synthetic lost response'});}
      return reply(200,{ok:true,carton:sealed,created});
    }
    if(action==='reopen_carton'){opened.push(data);sealed=null;return reply(200,{ok:true,reopened:true});}
    return route.fallback();
  });
  // Delay the first real flow response to distinguish detection from success.
  const unit={id:itemId,load_id:trip.id,gc_code:customer.gc_code,customer_label:customer.name,
    directory_customer_id:customer.id,item_type:'SHEIN',boxes:0,pieces:7,updated_at:'2027-01-01T08:00:00Z'};
  const intake=[], arrivals=[], reviews=[];
  let release, registered;
  const inbound=new Promise(resolve=>{registered=resolve;});
  const releaseGate=new Promise(resolve=>{release=resolve;});
  await page.route('**/functions/v1/cargo-loads**',async route=>{
    const req=route.request();
    if(req.method()!=='POST')return route.fallback();
    const send=(status,json)=>route.fulfill({status,json,headers:{'access-control-allow-origin':'*'}});
    if(req.headers()['content-type']?.startsWith('multipart/')){
      const tracking=req.postData().match(/name="tracking_number"\r\n\r\n([^\r\n]+)/)?.[1];
      intake.push(tracking);
      if(intake.length===1){registered();await releaseGate;}
      return send(200,{ok:true,item:unit,load:trip});
    }
    const {action,data}=req.postDataJSON();
    if(action==='review_receive'||action==='receive_summary'){
      const review_key='b'.repeat(64);
      reviews.push({action,data});
      return send(200,{ok:true,item:unit,customer:{...customer,has_account:true},load:trip,
        parcels:keys.length,photo_trackings:[],review_key,
        ...(action==='receive_summary'?{notification:{linked:true,queued:true}}:{})});
    }
    if(action==='erbil_scan'){
      arrivals.push(data.tracking);
      if(data.tracking!==code)return send(409,{code:'outer_required',outer_code:code,error:'Scan the outer carton label.'});
      const counts={expected:1,in_erbil:1,complete:true,missing:0,registered:1,not_scanned:[]};
      return send(200,{ok:true,item:unit,load:{...trip,status:'arrived'},cartons:counts,load_cartons:{...counts,lines:1,lines_complete:1,lines_unknown:0,receipt_status:'complete'},
        scan:{kind:'packed',parcel_count:7,tracking_number:code,scanned_at:'2026-12-19T12:00:00Z',first_scan:true}});
    }
    return route.fallback();
  });
  await openLoad(page,loadId);
  const open=async()=>{
    await el('[data-item="'+itemId+'"] [data-open]').first().click();
    await el('[data-pack-item]').click();
    await el('[data-pack-code]').waitFor();
  };
  await open();
  await count(0);
  assert(await el('[data-pack-seal]').isDisabled());
  const read=async code=>{
    await el('[data-pack-code]').fill(code);
    await el('[data-pack-code]').press('Enter');
  };
  await read(keys[0]); await count(1); await success();
  await read(keys[0]); await count(1); await failure();
  await read('JTE99999999999');await count(1);await failure();
  assert.equal(attempts.length,0);
  await button('[data-pack-clear]');
  await button('[data-pack-all]');
  await count(8);
  await button('[data-pack-check][value="'+extra+'"]');
  await count(7);
  await button('[data-pack-picked]');
  assert.equal(await el('[data-pack-check]').count(),7);
  await button('[data-pack-picked]');
  for(const [language,width,action] of [['en',1280,'Seal carton'],['ar',320,'إغلاق الكرتون'],['ckb',390,'داخستنی کارتۆن']]){
    await lang(language);await page.setViewportSize({width,height:844});
    await page.waitForFunction(s=>document.querySelector('[data-pack-seal]')?.innerText.trim()===s,action);
    if (language==='en') assert.equal(await text('.gcp [data-live]'),'📷 Continuous scan');
    await fits();await shot('packing-'+language);
  }
  await button('[data-pack-seal]');
  await el('[data-pack-refresh]').waitFor();
  await failure();await count(7);
  assert.equal(await el('[data-sticker-print]').count(),0);
  assert.equal(attempts.length,1);
  await button('[data-pack-seal]');
  await el('[data-pack-label] .gcs-qr svg').waitFor();
  await success();
  assert.equal(attempts.length,2);assert.deepEqual(attempts[0],attempts[1]);
  assert.deepEqual(attempts[0].trackings,keys);
  assert.equal(attempts[0].customer_id,customer.id);
  assert.equal(attempts[0].load_id,trip.id);
  assert.match(attempts[0].request_id,/^[0-9a-f-]{36}$/i);
  assert.equal(await text('.gcs-code'),code);
  assert.match(await text('.gcs-count'),/7 PARCELS/);
  assert.equal(await el('.gcp-contents li').count(),7);
  assert(await el('.gcs-barsvg rect').count()>10);
  await fits();await shot('sealed-ckb');
  // Feed actual pixels from the two printed symbols back to the scanner.
  const decoded=await page.evaluate(async()=>{
    const out=[];
    for(const [selector,width,height] of [['.gcs-barsvg',1360,250],['.gcs-qr svg',500,500]]){
      const copy=document.querySelector(selector).cloneNode(true);
      copy.setAttribute('width',width);copy.setAttribute('height',height);
      const image=new Image();
      image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(copy));
      await image.decode();
      const canvas=document.createElement('canvas');
      canvas.width=width+180;canvas.height=height+180;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(image,90,90,width,height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      const result=await window.gcLabelReader.read(new File([blob],'sealed.png',{type:blob.type}),{codeOnly:true});
      out.push(result?.tracking);
    }
    return out;
  });
  assert.deepEqual(decoded,[code,code]);
  for (const [index,size] of ['100x150','100x100','a4'].entries()){
    await el('[data-sticker-size]').selectOption(size);
    await button('[data-sticker-print]');
    await page.waitForFunction(n=>window.prints.length===n,index+1);
    const print=await page.evaluate(()=>window.prints.at(-1));
    assert.deepEqual(print,{code,count:'7 PARCELS',labels:1,qr:true,bars:true,size:'gcs-s-'+size});
    // The native iOS print sheet can issue afterprint before making its
    // snapshot (including after Paper Size changes). Keep labels isolated.
    await page.waitForTimeout(750);
    await page.emulateMedia({media:'print'});
    assert.equal(await el('#gcStickerSheet').count(),1);
    assert.equal(await el('#gcStickerSheet article').count(),1);
    assert.equal(await el('#gcStickerSheet .gcs-code').textContent(),code);
    const printed=await page.evaluate(()=>[...document.body.children].filter(n=>getComputedStyle(n).display!=='none'&&n.getBoundingClientRect().height>0).map(n=>n.id));
    assert.deepEqual(printed,['gcStickerSheet']);
    await page.emulateMedia({media:'screen'});
    assert.equal(await el('#gcStickerSheet').isVisible(),false);

  }
  await button('[data-pack-new]');
  assert.equal(await el('#gcStickerSheet').count(),0);
  assert.equal(await el('#gcStickerPage').count(),0);
  await el('[data-packed-id]').waitFor();
  assert.equal(await el('[data-pack-check]').count(),1);
  await read(keys[0]);await failure();
  assert.equal(await text('[data-pack-count]'),'0 / 1');
  await button('[data-packed-id]');
  await el('[data-pack-label] .gcs-code').waitFor();
  assert.equal(await text('[data-pack-label] .gcs-code'),code);
  assert.equal(attempts.length,2);
  await button('.gcp-reopen summary');await button('[data-pack-keep]');
  assert.equal(opened.length,0);
  await button('.gcp-reopen summary');await button('[data-pack-reopen]');
  await el('[data-pack-code]').waitFor();
  assert.deepEqual(opened,[{load_id:trip.id,carton_id:boxId,code}]);
  await count(0);
  assert.equal(await el('[data-packed-id]').count(),0);
  await el('#glModal [data-close]').first().click();
  await page.waitForFunction(()=>!document.getElementById('glModal'));
  // A bulk receipt can start with only those seven codes checked.
  await page.evaluate(([id,items])=>window.gcCargoOps.openPacking(id,items),[itemId,keys]);
  await count(7);
  fault='changed';
  await button('[data-pack-seal]');await el('[data-pack-refresh]').waitFor();await failure();
  await count(7);
  assert.equal(await el('[data-sticker-print]').count(),0);
  await page.evaluate(([id,items])=>window.gcCargoOps.openPacking(id,items),[itemId,[...keys,'OTHER12345']]);
  await count(0); // a stale preselection never silently becomes a subset
  assert(await el('[data-pack-seal]').isDisabled());
  // Simulated matching, conflicting and repeated camera observations.
  await page.evaluate(()=>{
    const lr=window.gcLabelReader;
    window.realLive=lr.live;
    lr.live=async opts=>{
      window.fakePackingCam=opts;
      const el=document.createElement('div');
      document.body.appendChild(el);
      const stop=()=>{el.remove();opts.onClose();};
      window.fakePackingStop=stop;
      return {el,stop,setStatus(){},setCount(){}};
    };
  });
  await button('[data-live]');
  const camera=async gc=>page.evaluate(([barcode,id])=>window.fakePackingCam.onCode(barcode,{gc:id,gcCodes:[id]}),[keys[0],gc]);
  assert.equal(await camera('GC-370'),false);await count(0);await failure();
  assert.equal(await camera('GC-340'),true);await count(1);await success();
  assert.equal(await camera('GC-340'),false);await count(1);await failure();
  await page.evaluate(()=>{window.fakePackingStop();window.gcLabelReader.live=window.realLive;});
  await el('#glModal [data-close]').first().click();
  assert(touched>=2);
  // Follow the operator's actual continuous receipt and packing shortcut.
  await page.evaluate(([l,c])=>window.gcCargoOps.bulkReceive(l,{gc:c.gc_code,type:'SHEIN',unit:'piece',customer:c}),[trip,customer]);
  const scanInput=async (selector,tracking)=>{
    await el(selector).fill(tracking);await el(selector).press('Enter');
  };
  const waitTones=async n=>page.waitForFunction(n=>window.tones.length>=n,n);
  await scanInput('#gcbCode',keys[0]);
  await Promise.race([inbound,new Promise((_,reject)=>{const t=setTimeout(()=>reject(new Error('no inbound post')),6000);t.unref();})]);
  assert.deepEqual(await tones(),[],'a scan awaiting the server must stay silent');
  release();
  await waitTones(1);await success();
  for(const key of keys.slice(1)){
    await scanInput('#gcbCode',key);await waitTones(1);await success();
  }
  assert.deepEqual(intake,keys);
  await scanInput('#gcbCode',keys[0]);await waitTones(2);await failure();
  assert.equal(await text('#glModal [data-count]'),'7');
  await el('#glModal [data-finish]').click();
  await el('[data-confirm-review]:enabled').waitFor();
  assert.equal(await el('[data-pack-line]').count(),0,'packing waits for the operator’s review');
  assert.deepEqual(reviews.map(r=>r.action),['review_receive']);
  assert.deepEqual(reviews[0].data.trackings,keys);
  assert.equal(reviews[0].data.directory_customer_id,customer.id);
  await el('[data-confirm-review]').click();
  await el('[data-pack-line]').click();
  assert.deepEqual(reviews.map(r=>r.action),['review_receive','receive_summary']);
  assert.deepEqual(reviews[1].data,{...reviews[0].data,review_key:'b'.repeat(64)});
  await el('[data-pack-code]').waitFor();
  await count(7);
  await shot('seven-selected');
  fault='';
  await button('[data-pack-seal]');await el('.gcs-code').waitFor();await success();
  assert.equal(sealed.parcel_count,7);
  await el('#glModal [data-close]').first().click();
  trip.status='shipped';
  await page.evaluate(id=>window.gcCargoOps.openPacking(id),itemId);
  assert.equal(await el('[data-pack-seal]').count(),0);
  await button('[data-packed-id]');
  await el('[data-sticker-print]').waitFor();
  assert.equal(await el('[data-pack-reopen]').count(),0);
  await el('#glModal [data-close]').first().click();
  await page.evaluate(l=>window.gcCargoOps.erbilScan(l),trip);
  await scanInput('#gcoScanCode',keys[0]);
  await el('#glModal [data-result] .gcp-outer').waitFor();
  assert.equal(await text('#glModal [data-result] .gcp-outer'),code);await failure();
  await scanInput('#gcoScanCode',code);
  await el('#glModal [data-result] .gcp-received').waitFor();await success();
  assert((await text('#glModal [data-result] .gcp-received')).includes('7'));
  await shot('erbil-received');
  await scanInput('#gcoScanCode',code);await waitTones(2);await failure();
  assert.deepEqual(arrivals,[keys[0],code]);
  await el('#glModal [data-test-sound]').click();
  await waitTones(3);
  assert.deepEqual((await tones()).map(t=>t.hz),[1320,340,255]);
  assert.deepEqual(ctx.errors,[]);
  console.log('Carton packing passed: 7 into 1, sound, two symbols decoded, three print formats, retry, reprint, reopen, concurrent changes, three languages.');
} catch(e){
  if(page&&shots) await page.screenshot({path:shots+'/carton-failure.png'}).catch(()=>{});
  throw e;
} finally { await browser.close(); }
