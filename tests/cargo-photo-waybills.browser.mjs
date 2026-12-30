// Playwright + the bundled barcode printer. Real Code128 decoding and JPEG/PDF exports. No
// real account, object URL, upload or device share can leave this harness.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';
import { cargoLoadsMock } from './harness/mock-supabase.mjs';
const loadId = '7a1f0000-0000-4000-8000-000000000054';
const id = '00000000-0000-4000-8000-000000000953';
const customer = { id: '00000000-0000-4000-8000-000000000340', gc_code:'GC-340', name:'Test customer', is_active:true, has_account:true };
const item = {id,load_id:loadId,directory_customer_id:customer.id,gc_code:customer.gc_code,customer_label:customer.name,
  item_type:'SHEIN',boxes:0,pieces:20,dubai_photo_count:20,erbil_photo_count:0,updated_at:'2026-12-30T01:00:00Z'};
const numbers = Array.from({length:20},(_,i)=>'JTE30000000'+String(i+1).padStart(4,'0'));
numbers[3]='49000000000027';
numbers[4]='50079547782174';
const browser = await launchStaffBrowser();
const overrides = {
  'fn:cargo-loads': (url,req) => {
    const view = url.searchParams.get('view');
    if (view==='parcel') return {ok:true,parcel:null,prealert:null};
    if (view==='customer') return {ok:true,customer};
    return cargoLoadsMock(url,req);
  },
};
try {
  const { page, errors } = await staffPage(browser,{tab:'loads-dubai',width:390,overrides});
  page.setDefaultTimeout(20000);
  const printed = await page.evaluate(codes => codes.map(code => {
    const label = document.createElement('canvas');
    JsBarcode(label, code, {format:'CODE128', width:3, height:155, margin:35, fontSize:26});
    return label.toDataURL().split(',')[1];
  }), numbers);
  const labels = printed.map((base64,i)=>({name:'label-'+i+'.png',mimeType:'image/png',
    buffer:Buffer.from(base64,'base64')}));
  await page.route('**/__photo_fixture/*', route => {
    const index=Number(new URL(route.request().url()).pathname.split('/').at(-1));
    return route.fulfill({status:200,contentType:'image/png',body:labels[index].buffer});
  });
  const m = page.locator('#glModal');
  const field = s => m.locator(s);
  const screenshot = async tag => {
    if (process.env.TEST_ARTIFACTS) await page.screenshot({path:process.env.TEST_ARTIFACTS+'/'+tag+'.png'});
  };
  await page.locator('[data-receive="'+loadId+'"]').click();
  await field('#glGc').fill(customer.gc_code);
  await field('#glType').fill('SHEIN');
  await page.evaluate(({customer,item})=>{
    const base = window.fetch.bind(window);
    const x = window.photoTest = {customer,item,posts:[],shares:[],limit:25,abort:true,bytes:[],fail:false,cloud:[],urls:[],edits:[]};
    Object.defineProperty(navigator, 'canShare', {configurable:true,value:({files})=>Boolean(files && files.length<=x.limit)});
    Object.defineProperty(navigator, 'share', {configurable:true,value:async({files,text})=>{
      x.shares.push({names:files.map(f=>f.name),text,sizes:files.map(f=>f.size)});
      if (x.abort) { x.abort=false; throw new DOMException('cancel','AbortError'); }
      if(files[0].type==='application/pdf') x.pdf=files[0];
      else x.last=files;
    }});
    window.fetch = async (url,options)=>{
      const uri=new URL(url,location.href);
      if (uri.pathname.startsWith('/__photo_fixture/')) {
        if(x.fail && uri.pathname.endsWith('/12')) return new Response(null,{status:503});
        x.cloud.push(uri.pathname);
        return new Response(x.images[Number(uri.pathname.split('/').at(-1))],{status:200});
      }
      if (!uri.pathname.endsWith('/functions/v1/cargo-loads')) return base(url,options);
      if (uri.searchParams.get('view')==='item') {
        return Response.json({ok:true,can:{origins:['dubai'],erbil:true},load:{id:item.load_id,origin:'dubai',mode:'land',load_code:'54',status:'shipped'},
          item: x.changed ? {...item,directory_customer_id:'another'} : item,customer,parcels:[],whatsapp_text:'Test',
          dubai_photos:x.urls,erbil_photos:[],delivery_photos:[],photo_map:{origin:x.tracks,erbil:[]}});
      }
      const body = options?.body;
      if (!(body instanceof FormData)) {
        if (typeof body==='string' && JSON.parse(body).action==='tag_photos') {
          const {data}=JSON.parse(body);x.edits.push(data);
          data.changes.forEach(c=>x.tracks[c.index].tracking=c.tracking);
          return Response.json({ok:true,tagged:data.changes.length});
        }
        return base(url,options);
      }
      const files=body.getAll('photos');
      const action=body.get('action'),codes=JSON.parse(body.get('photo_tracking')||'[]');
      x.posts.push({action,codes,names:files.map(f=>f.name),pieces:body.get('pieces'),boxes:body.get('boxes'),
        mode:body.get('photo_pieces'),gc:body.get('gc_code'),code:body.get('tracking_number'),stickers:body.has('stickers')});
      if (action==='receive_photo_batch') {
        x.images=(x.images||[]).concat(files);
        return Response.json({ok:true,photo_batch:body.get('photo_batch'),next_offset:Number(body.get('photo_offset'))+files.length});
      }
      x.tracks=codes.map((tracking,index)=>({tracking,booked:true,index}));
      x.urls=codes.map((_,n)=>location.origin+'/__photo_fixture/'+n+'?private=fixture');
      return Response.json({ok:true,customer,item,photo_tracking:codes,tracking_number:body.get('tracking_number'),
        notification:{queued:true},whatsapp_text:'Test'});
    };
  },{customer,item});
  await field('#glPhotoInCamera').setInputFiles(labels[0]);
  await page.waitForFunction(code=>document.querySelector('#glTrack')?.value===code,numbers[0]);
  assert.equal(await field('#glPieces').inputValue(),'1');
  assert.equal(await field('#glBoxes').inputValue(),'0');
  await field('#glPhotoIn').setInputFiles(labels.slice(1));
  await page.waitForFunction(()=>document.querySelector('#glPieces').value==='20',null,{timeout:55000}).catch(async e=>{
    console.log(await field('[data-count]').innerText(),await field('[data-code-note]').allTextContents(),await field('[data-photo-code]').evaluateAll(a=>a.map(i=>i.value)));throw e;
  });
  for(const offset of [0,12]){
    if(offset) await field('[data-next-photo]').click();
    assert.deepEqual(await field('[data-photo-code]').evaluateAll(a=>a.map(i=>i.value)),numbers.slice(offset,offset+12));
    assert.equal(await m.evaluate(el=>el.scrollWidth<=el.clientWidth+2),true);
    if(!offset) {
      await field('[data-photo-pieces]').scrollIntoViewIfNeeded();
      await page.waitForFunction(()=>document.querySelector('.gl-thumb img')?.naturalWidth>0);
      await screenshot('review-first');
      assert.ok(await field('[data-photo-end]').isVisible());
      await field('.gcp-expand').first().click();
      await field('[data-zoom]').click();
      assert.equal(await field('.gcp-zoom').evaluate(el=>el.scrollWidth>el.clientWidth),true);
      await page.keyboard.press('Escape');
      await field('[data-photo-back]').waitFor({state:'detached'});
      assert.equal(await field('#glPieces').inputValue(),'20');
      assert.equal(await field('[data-photo-code="0"]').inputValue(),numbers[0]);
    }
  }
  await field('[data-photo-code="19"]').fill(numbers[1]);
  assert.equal(await field('#glPieces').inputValue(),'19');
  await field('[data-photo-code="19"]').fill('');
  await field('.gl-submit').click();
  assert.equal(await page.evaluate(()=>window.photoTest.posts.length),0,'Unreadable photo blocked');
  await field('[data-photo-code="19"]').fill(numbers[19]);
  await field('.gl-submit').click();
  await field('[data-result] [data-share]').waitFor();
  const posted=await page.evaluate(()=>window.photoTest.posts);
  assert.deepEqual(posted.map(p=>p.names.length),[8,8,4,0]);
  assert.deepEqual(posted.flatMap(p=>p.names),labels.map(f=>f.name));
  assert.ok(posted.every(p=>p.gc===customer.gc_code && p.boxes==='0' && p.pieces==='20' && p.mode==='1' && p.code===numbers[0] && !p.stickers));
  for(const p of posted)assert.deepEqual(p.codes,numbers);
  console.log('PASS 20 real labels, separate camera and gallery, duplicate, manual correction, batched single customer receipt');
  await field('[data-result] [data-share]').click();
  await field('[data-files]').waitFor();
  assert.equal(await page.evaluate(()=>window.photoTest.shares.length),0);
  assert.equal(await field('.gcp-samples img').count(),20);
  await screenshot('whatsapp');
  await field('[data-files]').click();
  assert.equal(await field('[data-next-group]').isHidden(),true);
  await field('[data-files]').click();
  const shares = await page.evaluate(()=>window.photoTest.shares);
  assert.equal(shares.length,2);
  for(const s of shares){
    assert.deepEqual(s.names,numbers.map((n,i)=>'Globall-'+String(i+1).padStart(4,'0')+'-'+n+'.jpg'));
    for(const code of numbers)assert.ok(s.text.includes(code));
    assert.ok(!s.text.includes('https://') && s.sizes.every(n=>n>1000));
  }
  await field('[data-pdf]').click();
  await field('[data-pdf-share]').waitFor();
  await field('[data-pdf-share]').click();
  assert.ok(await page.evaluate(()=>window.photoTest.pdf?.size>20000));
  if(process.env.TEST_ARTIFACTS){
    const data=await page.evaluate(async()=>Array.from(new Uint8Array(await window.photoTest.pdf.arrayBuffer())));
    await writeFile(process.env.TEST_ARTIFACTS+'/photos.pdf',Buffer.from(data));
  }
  console.log('PASS user-initiated native share, cancel without resend, matching filenames and text, 20 page PDF');
  await field('[data-photo-back]').click();
  await field('[data-close]:visible').last().click();
  await page.evaluate(id=>window.gcCargoKit.openItem(id),id);
  assert.equal(await field('.gl-gallery .photo').count(),12);
  await field('[data-gallery] [data-next]').click();
  assert.equal(await field('.gl-gallery .photo').count(),8);
  assert.equal(await field('.gcp-saved bdi').last().textContent(),numbers[19]);
  await page.waitForFunction(()=>document.querySelector('.gl-gallery img')?.naturalWidth>0);
  await screenshot('saved-last');
  await page.evaluate(()=>{window.photoTest.limit=8;window.photoTest.fail=true;});
  await field('[data-share-gallery="origin"]').click();
  await field('[data-retry]').waitFor();
  assert.ok(await field('[data-files]').isHidden(),'No partial share on failed download');
  await page.evaluate(()=>{window.photoTest.fail=false;window.photoTest.abort=true;});
  await field('[data-retry]').click();
  await field('[data-files]').waitFor();
  await field('[data-files]').click();
  assert.equal(await field('[data-next-group]').isHidden(),true,'Cancel cannot advance');
  for(const count of [8,8,4]){
    await field('[data-files]').click();
    assert.equal(await page.evaluate(()=>window.photoTest.shares.at(-1).names.length),count);
    if(count===8){await field('[data-next-group]').click();await field('[data-files]').waitFor();}
  }
  const groups=await page.evaluate(()=>window.photoTest.shares.slice(-3));
  assert.deepEqual(groups.flatMap(s=>s.names),shares[0].names);
  assert.ok(!JSON.stringify(groups).includes('private='));
  console.log('PASS from last gallery page, no skipped pictures on download error, 8+8+4 device limit');
  await field('[data-photo-back]').click();
  await page.evaluate(()=>{window.photoTest.limit=0;});
  await field('[data-share-gallery="origin"]').click();
  await field('[data-pdf]').waitFor();
  assert.ok(await field('[data-files]').isHidden());
  assert.equal(await field('.gcp-samples img').count(),20);
  const nativeBefore=await page.evaluate(()=>window.photoTest.shares.length);
  await field('[data-pdf]').click();
  await field('[data-download]').waitFor();
  assert.ok(await field('[data-pdf-share]').isHidden());
  assert.equal(await field('[data-download]').getAttribute('download'),'Globall-1-20.pdf');
  assert.equal(await page.evaluate(()=>window.photoTest.shares.length),nativeBefore,'no automatic share or send');
  await field('[data-photo-back]').click();
  console.log('PASS download-only browser keeps all 20 photos and never launches a message automatically');
  await page.evaluate(()=>{window.photoTest.limit=25;window.photoTest.changed=true;});
  await field('[data-share-gallery]').click();
  await field('[data-retry]').waitFor();
  assert.equal(await field('.gcp-samples img').count(),0);
  await field('[data-photo-back]').click();
  await page.evaluate(()=>{const x=window.photoTest;x.changed=false;x.tracks=x.tracks.map((p,i)=>i===0?p:{index:i,tracking:null,booked:false});});
  await page.evaluate(id=>window.gcCargoKit.openItem(id),id);
  await field('[data-edit-links]').click();
  await field('[data-batch-read]').click();
  await field('[data-save-links]:enabled').waitFor({timeout:60000});
  await field('[data-save-links]').click();
  await field('[data-edit-links]').waitFor();
  const edits=await page.evaluate(()=>window.photoTest.edits[0]);
  assert.equal(edits.changes.length,19);
  assert.deepEqual(edits.changes.map(c=>c.tracking),numbers.slice(1));
  assert.ok(edits.changes.every(c=>c.before===null && !('path' in c) && c.index>0));
  assert.equal(edits.customer_id,customer.id);
  assert.deepEqual(errors,[]);
  console.log('PASS stale customer blocked, historical waybills reviewed separately without receiving goods');
}finally{ await browser.close(); }
