// Playwright + the bundled barcode printer. Real Code128 decoding and JPEG/PDF exports. No
// real account, object URL, upload or device share can leave this harness.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';
import { cargoLoadsMock } from './harness/mock-supabase.mjs';
import { checkWaybillLayout } from './harness/waybill-layout.mjs';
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
  // Simulate a staff phone that received an incomplete photo script.
  // Opening intake must retry the pinned asset, never quietly drop evidence.
  const scripts=[];
  const { page, errors } = await staffPage(browser,{tab:'loads-dubai',width:390,overrides,
    beforeNavigate:p=>p.route(url=>url.pathname==='/gc-cargo-photos-20261230.js',route=>{
      scripts.push(new URL(route.request().url()));
      if(scripts.length===1)return route.fulfill({status:200,contentType:'application/javascript',body:'/* incomplete */'});
      return route.fallback();
    })});
  page.setDefaultTimeout(20000);
  // A tilted, single central Code 128 gives ZXing a narrow horizontal
  // slice. OCR must never certify the shorter GC-34 on this GC-340 label.
  const tilted = await page.evaluate(async()=>{
    const paper=document.createElement('canvas'), bars=document.createElement('canvas');
    paper.width=920;paper.height=352;
    const b=paper.getContext('2d'), code='50079349810121';
    b.fillStyle='#fff';b.fillRect(0,0,paper.width,paper.height);
    b.font='bold 40px sans-serif';b.fillStyle='#151f28';b.fillText('Consignee:   GC-340',40,62);
    JsBarcode(bars,code,{format:'CODE128',width:4,height:152,fontSize:34,margin:17});
    b.drawImage(bars,(paper.width-bars.width)/2,84);
    const results=[];
    for (const angle of [-14,18]) {
      const c=document.createElement('canvas');c.width=1280;c.height=1024;
      const ctx=c.getContext('2d',{alpha:false});
      ctx.fillStyle='#bda280';ctx.fillRect(0,0,c.width,c.height);
      ctx.translate(640,512);ctx.rotate(angle*Math.PI/180);
      ctx.drawImage(paper,-paper.width/2,-paper.height/2);
      const blob=await new Promise(ok=>c.toBlob(ok,'image/jpeg',.84));
      const file=new File([blob],'tilted.jpg',{type:'image/jpeg'});
      const r=await gcLabelReader.read(file,{photoOnly:true});
      results.push({tracking:r.tracking,gc:r.gc,certain:r.gcCertain});
      c.width=0;
    }
    return results;
  });
  for(const result of tilted) {
    assert.equal(result.tracking,'50079349810121');
    if (result.certain) assert.equal(result.gc,'GC-340');
  }
  console.log('PASS tilted labels keep the complete GC or require review, never auto-approve a prefix');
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
  assert.equal(scripts.length,2);
  assert.equal(scripts[1].origin,scripts[0].origin);
  assert.match(scripts[0].searchParams.get('v'),/^[0-9a-f]{16}$/);
  assert.equal(scripts[1].searchParams.get('v'),scripts[0].searchParams.get('v'));
  assert.equal(scripts[1].searchParams.get('gc_asset_retry'),'1');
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
        if (x.hold) {
          x.hold = false;
          return new Promise((_,reject) => options.signal.addEventListener('abort', () => {
            x.cancelled = true;
            reject(new DOMException('interrupted', 'AbortError'));
          }, {once:true}));
        }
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
        if (typeof body==='string' && JSON.parse(body).action==='erbil_owner') {
          const {data}=JSON.parse(body); (x.lookups ||= []).push(data);
          const owner=x.other===data.tracking ? {
            gc_code:'GC-341',customer_label:'Second customer',load_code:'55',origin:'dubai',item_type:'Test',booked:true,
          } : x.tracks.some(r=>r.tracking===data.tracking)?{
            gc_code:item.gc_code,customer_label:item.customer_label,load_code:'54',origin:'dubai',item_type:'SHEIN',booked:false,
          }:null;
          return Response.json({ok:true,tracking:data.tracking,owner});
        }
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
  // A fast, clear tracking read is not approval of uncertain recipient
  // print. Correcting the tracking field must not clear this separate check.
  await page.evaluate(()=>{
    const read = gcLabelReader.read;
    gcLabelReader.read = async (...args)=>{
      gcLabelReader.read=read;
      return { ...await read(...args), gc:'GC-340', gcCodes:['GC-340'], gcCertain:false };
    };
  });
  await field('#glPhotoInCamera').setInputFiles(labels[0]);
  await page.waitForFunction(code=>document.querySelector('#glTrack')?.value===code,numbers[0]);
  assert.equal(await field('#glPieces').inputValue(),'1');
  assert.equal(await field('#glBoxes').inputValue(),'0');
  const verifyPrint=field('[data-confirm-code="0"]');
  await verifyPrint.waitFor();
  assert.match(await field('[data-code-note]').first().innerText(),/GC/);
  await field('[data-photo-code="0"]').fill(numbers[1]);
  await field('[data-photo-code="0"]').fill(numbers[0]);
  assert.ok(await verifyPrint.isVisible());
  await field('.gl-submit').click();
  assert.equal(await page.evaluate(()=>window.photoTest.posts.length),0);
  await verifyPrint.click();
  assert.ok(await verifyPrint.isHidden());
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
  assert.equal(await field('#glBoxes').inputValue(),'0');
  assert.equal(await field('#glPieces').inputValue(),'20');
  await field('#glBoxes').fill('5');
  assert.equal(await field('#glPieces').inputValue(),'15');
  await field('[data-photo-code="19"]').fill(numbers[1]);
  assert.equal(await field('#glBoxes').inputValue(),'5');
  assert.equal(await field('#glPieces').inputValue(),'14');
  await field('[data-photo-code="19"]').fill(numbers[19]);
  assert.equal(await field('#glPieces').inputValue(),'15');
  for (const wrong of ['21','-1','1.5','']) {
    await field('#glBoxes').fill(wrong);
    await field('.gl-submit').click();
    assert.equal(await page.evaluate(()=>window.photoTest.posts.length),0,'No upload with invalid split');
  }
  await field('#glPieces').fill('15');
  assert.equal(await field('#glBoxes').inputValue(),'5');
  await field('[data-jump-count]').click();
  assert.equal(await field('#glBoxes').evaluate(input => document.activeElement === input), true);
  await field('#glBoxes').fill('0');
  assert.equal(await field('#glPieces').inputValue(),'20');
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
  assert.equal(await field('#glErbilIn').count(),0,'No second photo intake or misleading limit for Erbil');
  assert.equal(await field('.gl-erbil-weight .gl-erbil').count(),1,'weighing remains available on its own');
  assert.equal(await field('.gl-edit [data-erbil]').count(),0,'line editing is separate from arrival and weighing');
  assert.match(await field('[data-photo-tally]').textContent(),/20 \/ 20/);
  assert.ok(await field('.gl-share [data-share]').isEnabled());
  await field('[data-gallery] [data-next]').click();
  assert.equal(await field('.gl-gallery .photo').count(),8);
  assert.equal(await field('.gcp-saved bdi').last().textContent(),numbers[19]);
  await checkWaybillLayout(page, field('.gl-gallery').first());
  await page.waitForFunction(()=>document.querySelector('.gl-gallery img')?.naturalWidth>0);
  await screenshot('saved-last');
  await page.evaluate(()=>{window.photoTest.limit=8;window.photoTest.fail=true;});
  await field('[data-share-gallery="origin"]').click();
  await field('[data-retry]').waitFor();
  assert.ok(await field('[data-files]').isHidden(),'No partial share on failed download');
  // No HTTP error or response when LTE drops. Shorten the per-request
  // deadline in this fixture, then retry the very same group of files.
  const beforeStall=await page.evaluate(()=>{
    const x=window.photoTest;
    x.fail=false; x.hold=true; x.realTimer=window.setTimeout;
    window.setTimeout=(cb,ms,...args)=>x.realTimer.call(window,cb,ms===25000?250:ms,...args);
    return x.shares.length;
  });
  await field('[data-retry]').click();
  await page.waitForFunction(()=>window.photoTest.cancelled);
  await field('[data-retry]').waitFor();
  await page.evaluate(()=>{ window.setTimeout=window.photoTest.realTimer; });
  assert.ok(await field('[data-files]').isHidden(),'Never share an incomplete group after a stalled download');
  assert.equal(await page.evaluate(()=>window.photoTest.shares.length),beforeStall);
  await page.evaluate(()=>{window.photoTest.abort=true;});
  await field('[data-retry]').click();
  await field('[data-files]').waitFor();
  await field('[data-files]').click();
  assert.equal(await field('[data-next-group]').isHidden(),true,'Cancel cannot advance');
  await field('[data-pdf]').click();
  await field('[data-pdf-share]').waitFor();
  assert.equal(await field('[data-download]').getAttribute('download'),'Globall-1-20.pdf');
  await field('[data-pdf-share]').click();
  assert.ok(await field('[data-next-group]').isHidden(),'a complete PDF needs no second volume');
  const combined=await page.evaluate(()=>window.photoTest.shares.at(-1));
  assert.deepEqual(combined.names,['Globall-1-20.pdf']);
  assert.ok(numbers.every(n=>combined.text.includes(n)));
  await screenshot('limited-photos-and-pdf');
  for(const [count,range,left] of [[8,'1–8 / 20',12],[8,'9–16 / 20',4],[4,'17–20 / 20',0]]){
    assert.ok((await field('[data-files]').innerText()).includes(range),'visible group and total');
    await field('[data-files]').click();
    if(left)assert.ok((await field('.gcp-panel .gcp-note').innerText()).includes(String(left)),'visible remaining count');
    assert.equal(await page.evaluate(()=>window.photoTest.shares.at(-1).names.length),count);
    if(count===8){await field('[data-next-group]').click();await field('[data-files]').waitFor();}
  }
  const groups=await page.evaluate(()=>window.photoTest.shares.slice(-3));
  assert.deepEqual(groups.flatMap(s=>s.names),shares[0].names);
  assert.ok(!JSON.stringify(groups).includes('private='));
  console.log('PASS from last gallery page, retry after failed and stalled downloads, 8+8+4 device limit');
  await field('[data-photo-back]').click();
  // The camera summary already contains all the numbers, unlike a
  // gallery note. Reusing it can silently drop the text from native shares.
  await page.evaluate(({numbers,item,customer})=>{
    const x=window.photoTest;
    const rows=numbers.map((tracking,i)=>({tracking,file:x.images[i]}));
    const summary=rows.concat(Array.from({length:980},(_,i)=>({tracking:'JTE40000'+String(i).padStart(7,'0')})));
    const text=gcCargoPhotos.listText('Globall Cloud · GC-340',summary);
    gcCargoPhotos.share({actor:gcStaffIdentity.id,item,customer,rows,text});
  },{numbers,item,customer});
  for(const [offset,count] of [[0,8],[8,8],[16,4]]){
    if(offset)await field('[data-next-group]').click();
    await field('[data-files]').waitFor();
    const preview=await field('.gcp-panel .gl-wa').textContent();
    await field('[data-files]').click();
    const sent=await page.evaluate(()=>window.photoTest.shares.at(-1));
    assert.equal(sent.text,preview);
    assert.ok(sent.text.length<=950 && sent.text.includes('GC-340') && !sent.text.includes('JTE40000'));
    assert.deepEqual(numbers.filter(n=>sent.text.includes(n)),numbers.slice(offset,offset+count));
    assert.deepEqual(sent.names,shares[0].names.slice(offset,offset+count));
  }
  await field('[data-photo-back]').click();
  console.log('PASS long scan summary sends only the tracking numbers in each photo group');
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
  // In the native app even the download link opens a cancelable chooser.
  // Exercise a real multi-volume PDF without allocating 50 MiB of photos.
  await page.evaluate(({numbers,item,customer})=>{
    const x=window.photoTest;
    x.limit=25;
    x.oldShare=navigator.share;
    x.attempts=[];
    window.__gcReceiptHandler=true;
    const actual=Object.getOwnPropertyDescriptor(Blob.prototype,'size').get;
    Object.defineProperty(File.prototype,'size',{configurable:true,get(){
      return this.type==='image/jpeg'?17*1024*1024:actual.call(this);
    }});
    Object.defineProperty(navigator,'share',{configurable:true,value:({files,text})=>new Promise((resolve,reject)=>{
      x.attempts.push([files.length,files[0].name,Boolean(text)]);
      x.reply=result=>result==='ok'?resolve():reject(new DOMException('Test chooser',result));
    })});
    const rows=numbers.slice(0,3).map((tracking,i)=>({tracking,file:x.images[i]}));
    gcCargoPhotos.share({actor:gcStaffIdentity.id,item,customer,rows,text:'GC-340'});
  },{numbers,item,customer});
  await field('[data-files]').waitFor();
  await field('[data-pdf]').click();
  const receipt=field('[data-download][data-receipt-share]');
  await receipt.waitFor();
  assert.equal(await receipt.getAttribute('download'),'Globall-1-1.pdf');
  const choices=[];
  for(const result of ['AbortError','DataError','ok']){
    await receipt.click();
    await receipt.click();
    choices.push([1,'Globall-1-1.pdf',false]);
    assert.deepEqual(await page.evaluate(()=>window.photoTest.attempts),choices,'one file-only handoff while busy');
    assert.ok(await field('[data-next-group]').isHidden(),'wait for the chooser');
    await page.evaluate(r=>window.photoTest.reply(r),result);
    assert.equal(await field('[data-next-group]').isVisible(),result==='ok','stay on the same PDF on cancel or failure');
  }
  await field('[data-next-group]').click();
  await field('[data-files]').waitFor();
  assert.ok((await field('[data-files]').innerText()).includes('2–2 / 3'),'continue at the first unshared volume');
  await field('[data-photo-back]').click();
  await page.evaluate(()=>{
    delete window.__gcReceiptHandler;
    delete File.prototype.size;
    Object.defineProperty(navigator,'share',{configurable:true,value:window.photoTest.oldShare});
  });
  console.log('PASS cancel, fail or confirm a mobile PDF without skipping any photos');
  await page.evaluate(()=>{window.photoTest.limit=25;window.photoTest.changed=true;});
  await field('[data-share-gallery]').click();
  await field('[data-retry]').waitFor();
  assert.equal(await field('.gcp-samples img').count(),0);
  await field('[data-photo-back]').click();
  await page.evaluate(()=>{const x=window.photoTest;x.changed=false;x.tracks=x.tracks.map((p,i)=>i===0?p:{index:i,tracking:null,booked:false});});
  await page.evaluate(id=>window.gcCargoKit.openItem(id),id);
  await field('[data-edit-links]').click();
  // A later decoder timeout or a read without a recipient must not erase
  // evidence already seen on this exact photo, even after a manual edit.
  await page.evaluate(number=>{
    const original=gcLabelReader.read;
    let i=0;
    gcLabelReader.read=async()=>{
      ++i;
      if(i===1) return {tracking:number,format:'code_128',gc:'GC-3401',gcCodes:['GC-3401'],gcCertain:true};
      if(i===2) throw new Error('ocr_timeout');
      if(i===3) throw new Error('label_multiple_parcels');
      gcLabelReader.read=original;
      return {tracking:number,format:'code_128',gcCodes:[]};
    };
  },numbers[1]);
  for (const n of [1,2]) {
    const button=field('[data-read-code="'+n+'"]');
    const input=field('[data-photo-code="'+n+'"]');
    const note=field('.gcp-waybill').filter({has:page.locator('[data-photo-code="'+n+'"]')}).locator('[data-code-note]');
    await button.click();
    await field('[data-read-code="'+n+'"]:enabled').waitFor();
    const warning=await note.innerText();
    assert.ok(warning.includes(n===1?'ناگونجێت':'چەند بارکۆد'));
    await button.click();
    await field('[data-read-code="'+n+'"]:enabled').waitFor();
    await input.fill(numbers[n]);
    assert.equal(await note.innerText(),warning);
    await field('[data-save-links]').click();
    await field('[data-photo-code="'+n+'"]:enabled').waitFor();
    assert.equal(await page.evaluate(()=>window.photoTest.edits.length),0);
    await input.fill('');
  }
  await field('[data-photo-back]').click();
  await field('[data-edit-links]').click();
  console.log('PASS retries never erase conflicting owners or multiple parcels on the same gallery photo');
  await field('[data-batch-read]').click();
  await field('[data-save-links]:enabled').waitFor({timeout:60000});
  await field('[data-save-links]').click();
  await field('[data-edit-links]').waitFor();
  const edits=await page.evaluate(()=>window.photoTest.edits[0]);
  assert.equal(edits.changes.length,19);
  assert.deepEqual(edits.changes.map(c=>c.tracking),numbers.slice(1));
  assert.ok(edits.changes.every(c=>c.before===null && !('path' in c) && c.index>0));
  assert.equal(edits.customer_id,customer.id);
  console.log('PASS stale customer blocked, historical waybills reviewed separately without receiving goods');
  // Recreate the old attachment-only shipment. The last gallery page must
  // never select the last eight photos as the entire WhatsApp payload.
  await page.evaluate(()=>{const x=window.photoTest; x.tracks=x.tracks.map(({index})=>({index,tracking:null,booked:false}));});
  await page.evaluate(id=>window.gcCargoKit.openItem(id),id);
  await field('[data-gallery] [data-next]').click();
  assert.match(await field('[data-photo-tally]').textContent(),/0 \/ 20/);
  await field('[data-scan-legacy]').scrollIntoViewIfNeeded();
  await screenshot('old-line');
  const originalShares=await page.evaluate(()=>window.photoTest.shares.length);
  await field('.gl-share [data-share]').click();
  await field('[data-save-links]:enabled').waitFor({timeout:60000});
  assert.equal(await page.evaluate(()=>window.photoTest.edits.length),1,'Reading never saves automatically');
  assert.equal(await page.evaluate(()=>window.photoTest.shares.length),originalShares);
  await field('[data-save-links]').click();
  await field('[data-files]').waitFor();
  assert.equal(await field('.gcp-samples img').count(),20);
  assert.equal(await page.evaluate(()=>window.photoTest.edits[1].changes.length),20);
  await field('[data-files]').click();
  assert.deepEqual(await page.evaluate(()=>window.photoTest.shares.at(-1).names),shares[0].names);
  await field('[data-photo-back]').click();
  await field('[data-find-owner]').click();
  const finder=field('#gcoOwnerCode');
  await finder.fill(numbers[19].toLowerCase()); await finder.press('Enter');
  await field('[data-owner-result] .ok').waitFor();
  const owner=await field('[data-owner-result]').innerText();
  assert.ok(owner.includes(customer.name)&&owner.includes(customer.gc_code)&&owner.includes(numbers[19]));
  await screenshot('erbil-owner');
  await finder.fill('JTE999999999999'); await finder.press('Enter');
  await field('[data-owner-result] .warn').waitFor();
  assert.ok(!(await field('[data-owner-result]').innerText()).includes(customer.name),'no stale owner');
  assert.deepEqual(await page.evaluate(()=>window.photoTest.lookups),[{tracking:numbers[19]},{tracking:'JTE999999999999'}]);
  await field('[data-photo-back]').click();
  // The receiver need not know the sender, shipment or customer first.
  // Generate real Code 128 frames. The owner lookup must distinguish
  // holding one label in view from returning to it after another parcel.
  const other = 'JTE300590000102';
  await page.evaluate(other=>{
    window.photoTest.other=other;
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{
      const sensor=document.createElement('canvas'),ctx=sensor.getContext('2d');
      sensor.width=1280; sensor.height=720;
      window.showLabels=(...codes)=>{
        ctx.fillStyle='#fff';ctx.fillRect(0,0,sensor.width,sensor.height);
        codes.forEach((code,i)=>{
          const print=document.createElement('canvas');
          JsBarcode(print,code,{format:'CODE128',width:3,height:150,fontSize:32,margin:25});
          ctx.drawImage(print,Math.round((1280-print.width)/2),codes.length===1?230:50+330*i);
        });
      };
      window.showLabels();
      const stream=sensor.captureStream(15), track=stream.getVideoTracks()[0];
      let pulse=0;
      const timer=setInterval(()=>{
        if (track.readyState==='ended') { clearInterval(timer);return; }
        ctx.fillStyle=++pulse%2?'#ddd':'#aaa';
        ctx.fillRect(0,0,10,10);
      },70);
      return stream;
    }}});
  },other);
  await page.evaluate(()=>{window.gcCargoKit.closeModal();window.gcStaffLoadTab('loads-erbil');});
  await page.locator('#view [data-op="erbilOwner"]').first().click();
  await finder.fill(numbers[0]);await finder.press('Enter');
  await field('[data-owner-result] .ok').waitFor();
  assert.ok((await field('[data-owner-result]').innerText()).includes(customer.gc_code));
  assert.deepEqual(await page.evaluate(()=>window.photoTest.lookups.at(-1)),{tracking:numbers[0]});
  assert.equal(await field('input[type=file]').count(),0,'Erbil only needs the number');
  const prior = await page.evaluate(()=>window.photoTest.lookups.length);
  await finder.fill('AWB:'+numbers[0]+'|tracking:'+other);
  await finder.press('Enter');
  await field('[data-owner-result] .warn').waitFor();
  assert.equal(await page.evaluate(()=>window.photoTest.lookups.length),prior);
  await field('[data-owner-live]').click();
  await page.locator('.gc-lr-live video').waitFor();
  const status = page.locator('.gc-lr-live-status');
  const show = async (code,gc)=>{
    await page.evaluate(v=>window.showLabels(v),code);
    await status.filter({hasText:code}).filter({hasText:gc}).waitFor({timeout:12500});
  };
  await show(numbers[0],customer.gc_code);
  await page.waitForTimeout(1250);
  await show(other,'GC-341');
  await show(numbers[0],customer.gc_code);
  assert.ok(!(await status.textContent()).includes('GC-341'));
  await page.evaluate(codes=>window.showLabels(...codes), [other,numbers[0]]);
  await page.locator('.gc-lr-live-status.warn').waitFor({timeout:12500});
  assert.doesNotMatch(await status.textContent(),/GC-34[01]/);
  await show(numbers[0],customer.gc_code);
  await page.locator('.gc-lr-live .gc-lr-done').click();
  assert.deepEqual(await page.evaluate(n=>window.photoTest.lookups.slice(n),prior),
    [numbers[0],other,numbers[0],numbers[0]].map(tracking=>({tracking})));
  console.log('PASS Erbil camera A-B-A, held label, ambiguous pair and fresh scan');
  assert.deepEqual(await page.evaluate(()=>window.photoTest.posts),posted,'no second receipt or new photo on lookup');
  assert.deepEqual(errors,[]);
  console.log('PASS 20 old photos read locally before WhatsApp, explicit save, all images shared and an Erbil lookup without receipt');
}finally{ await browser.close(); }
