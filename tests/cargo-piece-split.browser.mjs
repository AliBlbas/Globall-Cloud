// Run against the packaged staff site using only mock customers and generated labels.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage, setSiteLanguage } from './harness/staff-page.mjs';
import { cargoLoadsMock } from './harness/mock-supabase.mjs';

const load = {id:'7a1f0000-0000-4000-8000-000000000054', load_code:'54', origin:'dubai', mode:'land', status:'receiving'};
const id = '00000000-0000-4000-8000-000000000953';
const label = 'کۆمپانیای تاقیکردنەوە';
const codes = Array.from({length:20}, (_, i) => 'JTE30000000' + String(i+1).padStart(4, '0'));
const customer = {id:'00000000-0000-4000-8000-000000000340', name:'Example', gc_code:'GC-340', is_active:true};
const browser = await launchStaffBrowser();
try {
  const {page, errors} = await staffPage(browser, {tab:'loads-dubai', width:390, overrides:{
    'fn:cargo-loads': (url, req) => {
      const view = url.searchParams.get('view');
      if (view === 'parcel') return {ok:true, parcel:null, prealert:
        url.searchParams.get('tracking')==='JTE300000001999' ? {customer} : null};
      if (view === 'customer') return {ok:true, customer};
      return cargoLoadsMock(url, req);
    },
  }});
  page.setDefaultTimeout(12000);
  const q = selector => page.locator('#glModal').locator(selector);
  const open = () => page.locator('[data-receive="' + load.id + '"]').click();
  const close = () => q('[data-close]:visible').first().click();
  const state = () => page.evaluate(() => {
    const {posts, splits, summaries, shared, prompts, capturing} = window.unitTest;
    return {posts, splits, summaries, shared, prompts, capturing};
  });
  const shot = async name => {
    const overflow = await q('.gl-modal').evaluate(el=>el.scrollWidth-el.clientWidth);
    assert.ok(overflow<=2,name+' overflows by '+overflow);
    if (process.env.TEST_ARTIFACTS) await page.screenshot({
      path:process.env.TEST_ARTIFACTS+'/'+process.env.GC_BROWSER_ENGINE+'-'+name+'.png',
    });
  };
  await open();
  const images = await page.evaluate(({id, load, codes, customer}) => {
    const base = window.fetch;
    const x = window.unitTest = {posts:[], splits:[], summaries:[], prompts:[], shared:[],
      labelIndex:0, version:0, codes, load};
    const updated = () => new Date(Date.UTC(2026,11,31,1,0,++x.version)).toISOString();
    const png = code => {
      const canvas = document.createElement('canvas');
      JsBarcode(canvas, code, {format:'CODE128', width:2, height:112, margin:25, fontSize:20});
      return canvas;
    };
    Object.defineProperty(navigator,'canShare',{configurable:true, value:()=>true});
    Object.defineProperty(navigator,'share',{configurable:true, value:async ({text,files})=>{
      x.shared.push({text,files:files?.length});
    }});
    // Other suites exercise the decoder. Here deterministic reads isolate
    // the ownership, input and camera callbacks from OCR timing.
    gcLabelReader.read = async () => {
      const tracking = codes[x.labelIndex++ % codes.length];
      const gc = x.other ? 'GC-941' : null;
      return {tracking, trackingMethod:'barcode', format:'code_128', gc, gcCodes:gc ? [gc] : [], gcCertain:!!gc};
    };
    gcLabelReader.live = async config => {
      const el = document.createElement('div');
      el.innerHTML = '<span class="gc-lr-live-status"></span>';
      document.body.appendChild(el);
      x.capturing = config.capture;
      x.frame = code => config.onCode(code, {anchor:el, image:png(code), format:'code_128', gcCodes:[]});
      x.end = () => { el.remove(); config.onClose(); };
      return {el, stop:x.end, setCount(){}, setStatus(){}};
    };
    const confirmCustomer = gcLabelReader.confirmCustomer;
    gcLabelReader.confirmCustomer = async opt => {
      x.prompts.push({name:opt.name, photo:opt.withPhoto, tracking:opt.tracking});
      return confirmCustomer(opt);
    };
    const response = () => ({ok:true,load:x.load,item:x.item,customer:x.item.gc_code?customer:null,
      notification:{linked:false,queued:false},whatsapp_text:x.item.customer_label+' · '+x.item.boxes+' boxes · '+x.item.pieces+' pieces'});
    window.fetch = async (url, opt) => {
      const uri = new URL(url, location.href);
      if (!uri.pathname.endsWith('/functions/v1/cargo-loads')) return base(url,opt);
      if (uri.searchParams.get('view')==='item' && uri.searchParams.get('intake_counts')==='1') {
        x.reads=(x.reads || 0)+1;
        // A mismatched read must not replace a line. A second read returns
        // the actual revision without recording or announcing another parcel.
        const item=x.reads===1 ? {...x.item, gc_code:'GC-941',customer_label:'Other'} : x.item;
        return Response.json({ok:true,load:x.load,item});
      }
      if (uri.searchParams.get('view')==='item' && x.failDetails) {
        x.failedDetails=true;
        return Response.json({error:'Details unavailable'},{status:409});
      }
      if (uri.searchParams.get('view')==='item' && x.item) return Response.json({...response(),can:{origins:['dubai']},
        parcels:codes.map(tracking_number=>({tracking_number,kind:'carrier'})),
        dubai_photos:[],erbil_photos:[],delivery_photos:[],photo_map:{origin:[],erbil:[]}});
      if (opt?.body instanceof FormData) {
        const f=opt.body, files=f.getAll('photos');
        const row = {name:f.get('customer_label'),gc:f.get('gc_code'),boxes:+f.get('boxes'),pieces:+f.get('pieces'),
          track:f.get('tracking_number'), bulk:f.has('bulk'), codes:JSON.parse(f.get('photo_tracking') || '[]'),
          named:f.get('photo_named'),split:f.get('photo_split'),count:files.length,stickers:f.has('stickers'),
          file:files[0]?.name,override:f.get('prealert_ok'),registered:f.get('prealert_gc')};
        if(row.bulk && x.lost===row.track) {
          return Response.json({code:'duplicate_parcel',error:'Already saved',parcel:{
            tracking_number:row.track,load_id:load.id,load_code:load.load_code,this_scan:true,customer_label:row.name,
            gc_code:row.gc,item_id:id,item_type:'SHEIN'
          }},{status:409});
        }
        x.posts.push(row);
        if (f.get('action')==='receive_photo_batch') return Response.json({ok:true,photo_batch:f.get('photo_batch'),
          next_offset:Number(f.get('photo_offset'))+files.length});
        const prev = row.bulk ? x.item : null;
        x.item={id,load_id:load.id,updated_at:updated(),gc_code:row.gc,directory_customer_id:row.gc?customer.id:null,
          item_type:f.get('item_type'),customer_label:row.name || customer.name,
          boxes:(prev?.boxes||0)+row.boxes,pieces:(prev?.pieces||0)+row.pieces};
        if(row.bulk && row.track===codes.at(-1)) {
          x.lost=row.track;
          return Response.json({error:'Lost reply'},{status:503});
        }
        return Response.json({...response(),tracking_number:row.track,photo_tracking:row.codes});
      }
      if (typeof opt?.body==='string') {
        const {action,data}=JSON.parse(opt.body);
        if (action==='split_units') {
          x.splits.push(data);
          if (x.holdSplit) await new Promise(resolve=>{x.resumeSplit=resolve;});
          if (x.reject || data.expected_updated_at!==x.item.updated_at)
            return Response.json({code:'split_changed',error:'changed'},{status:409});
          x.item={...x.item,boxes:data.boxes,pieces:data.pieces,updated_at:updated()};
          if(x.loseSplit) {
            x.loseSplit=false;
            return Response.json({error:'Lost edit reply'},{status:503});
          }
          return Response.json({ok:true,item:x.item,whatsapp_text:response().whatsapp_text});
        }
        if (action==='review_receive' && data.photo_tracking) {
          x.preview=data;
          return Response.json({ok:true,item_id:id,review_key:data.review_key,photo_tracking:data.photo_tracking,
            photo_url:'https://fixture.invalid/checked-label.png'});
        }
        if (action==='review_receive' || action==='receive_summary') {
          if (action==='receive_summary') x.summaries.push(data);
          return Response.json({...response(),parcels:data.trackings.length,
            review_key:'c'.repeat(64),photo_trackings:codes});
        }
      }
      return base(url,opt);
    };
    return codes.map(code=>png(code).toDataURL().split(',')[1]);
  },{load,id,codes,customer});
  const labels = images.map((str,i)=>({name:'image-'+i+'.png',mimeType:'image/png',buffer:Buffer.from(str,'base64')}));
  await q('#glGc').fill('GC-340');
  await q('[data-nocode]').check();
  assert.equal(await q('#glGc').isVisible(),false);
  await q('.gl-submit').click();
  assert.equal((await state()).posts.length,0);
  await q('#glLabel').fill(label);
  await shot('name');
  await q('#glPhotoIn').setInputFiles(labels);
  await page.waitForFunction(()=>document.querySelector('#glPieces')?.value==='20');
  assert.equal(await q('#glBoxes').inputValue(),'0');
  assert.ok(await q('[data-stickers]').isHidden());
  await q('#glBoxes').fill('5');
  assert.equal(await q('#glPieces').inputValue(),'15');
  await q('[data-jump-count]').click();
  await shot('five-and-fifteen');
  await q('.gl-submit').click();
  await q('[data-result] [data-split-line]').waitFor();
  const r=await state();
  assert.deepEqual(r.posts.map(p=>p.count),[8,8,4,0]);
  for(const post of r.posts){
    assert.ok(post.named==='1' && post.split==='1' && !post.gc && post.name===label && !post.stickers);
    assert.deepEqual(post.codes,codes);
    assert.deepEqual([post.boxes,post.pieces],[5,15]);
  }
  await q('[data-result] [data-split-line]').click();
  assert.equal(await q('#gcpBoxes').inputValue(),'5');
  await q('#gcpPieces').fill('21');
  assert.ok(await q('[data-split-form] button').isDisabled());
  await q('#gcpPieces').fill('20');
  assert.equal(await q('#gcpBoxes').inputValue(),'0');
  await q('[data-split-form] button').click();
  await q('[data-result] .gl-wa').getByText(/0 boxes.*20 pieces/).waitFor();
  const corrected=await q('[data-result] .gl-wa').innerText();
  assert.match(corrected,/20 وێنە/);
  for (const code of codes) assert.ok(corrected.includes(code));
  await q('[data-result] [data-next]').click();
  assert.ok(await q('#glGc').isVisible());
  assert.ok(!await q('[data-nocode]').isChecked());
  assert.equal(await q('#glLabel').inputValue(),'');
  assert.equal(await q('#glGc').inputValue(),'');
  assert.equal(await q('#glTrack').inputValue(),'');
  assert.equal((await state()).shared.length,0);
  console.log('PASS 20 unlinked photo receipts, saved 5+15 and changed to 0+20, clean next recipient');
  await q('[data-nocode]').check();
  await q('#glLabel').fill(label);
  await page.evaluate(()=>{window.unitTest.other=true;});
  await q('#glPhotoInCamera').setInputFiles(labels[0]);
  await page.waitForFunction(()=>document.querySelector('[data-code-note]')?.textContent.includes('ناگونجێت'));
  await q('.gl-submit').click();
  assert.equal((await state()).posts.length,4,'an incompatible printed owner cannot be attached');
  await close();
  await page.evaluate(()=>{window.unitTest.other=false;window.unitTest.item=null;});
  await open();
  await q('[data-nocode]').check();
  await q('#glLabel').fill(label);
  await q('[data-bulk-scan]').click();
  assert.ok(await q('[data-nocode]').isChecked());
  assert.equal(await q('#gcbLabel').inputValue(),label);
  assert.ok(await q('#gcbGc').isHidden());
  assert.ok(await q('input[name=gcbUnit][value=piece]').isChecked());
  await q('#gcbLabel').fill('  ');
  assert.ok(await q('[data-live]').isDisabled());
  await q('#gcbLabel').fill(label);
  await shot('bulk-name');
  await q('[data-live]').click();
  await page.waitForFunction(()=>window.unitTest.frame);
  assert.equal((await state()).capturing,true);
  const firstFrame=page.evaluate(code=>window.unitTest.frame(code),codes[0]);
  const review=page.locator('dialog.gc-lr-review[open]');
  await review.waitFor();
  assert.ok((await review.innerText()).includes(label));
  assert.ok((await review.innerText()).includes(codes[0]));
  assert.match(await review.locator('#gcLrWarning').innerText(), /کڕیاری بێ کۆد/);
  assert.match(await review.locator('#gcLrGuidance').innerText(), /ناوی کڕیار/);
  assert.equal((await state()).posts.filter(p=>p.bulk).length,0);
  await shot('named-confirm');
  await review.locator('[data-decision="accept"]').click();
  await firstFrame;
  await page.evaluate(async codes=>{
    for(const code of codes.slice(1)) await window.unitTest.frame(code);
    await window.unitTest.frame(codes[0]);
    window.unitTest.end();
  },codes);
  await q('[data-queue] [data-retry]').click({timeout:22000});
  await q('[data-refresh-line]:enabled').waitFor();
  assert.equal(await q('[data-bulk-split] [data-split-line]').count(),0);
  assert.doesNotMatch(await q('[data-bulk-split]').innerText(),/GC-941|Other|19/);
  await q('[data-refresh-line]').click();
  await q('[data-bulk-split] [data-split-line]').waitFor({timeout:22000});
  assert.equal(await q('[data-count]').innerText(),'20');
  const bulk=await state();
  const live=bulk.posts.filter(p=>p.bulk);
  assert.equal(live.length,20);
  assert.deepEqual(live.map(p=>p.track),codes);
  assert.equal(bulk.prompts.filter(p=>p.photo).length,1);
  assert.equal(bulk.prompts.at(-1).name,label);
  assert.equal(bulk.summaries.length,0);
  assert.ok(live.every(p=>!p.gc && p.name===label && p.count===1 && p.file==='label.jpg' && p.pieces===1 && p.boxes===0));
  assert.equal(await q('[data-snapshots] [data-snapshot]').count(),3);
  await q('[data-bulk-split] [data-split-line]').click();
  assert.equal(await q('#gcpPieces').inputValue(),'20');
  await q('#gcpBoxes').fill('5');
  assert.equal(await q('#gcpPieces').inputValue(),'15');
  await shot('bulk-split');
  await page.evaluate(()=>{window.unitTest.loseSplit=true;window.unitTest.holdSplit=true;});
  await q('[data-split-form] button').click();
  await page.waitForFunction(()=>!!window.unitTest.resumeSplit);
  await page.evaluate(()=>{
    const m=document.getElementById('glModal');
    m.querySelector('.modal-head [data-close]').click();
    m.click();
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
  });
  await page.keyboard.press('Escape');
  assert.ok(await q('[data-split-form]').isVisible(),'dismissals must wait for a pending split');
  assert.equal((await state()).summaries.length,0);
  await page.evaluate(()=>{window.unitTest.holdSplit=false;window.unitTest.resumeSplit();});
  await q('[data-split-form] [role=alert]').waitFor();
  assert.ok(await q('[data-split-form] button').isDisabled());
  await q('[data-photo-back]').click();
  await q('[data-bulk-split]').getByText(/5.*15/).first().waitFor();
  await q('[data-finish]').click();
  await q('[data-confirm-review]:enabled').waitFor();
  assert.equal((await state()).summaries.length,0);
  assert.equal(await q('[data-review-pieces]').textContent(),'15');
  assert.equal(await q('[data-review-boxes]').textContent(),'5');
  assert.equal(await q('[data-review-photos]').textContent(),'20');
  assert.equal(await q('[data-review-trackings]').textContent(),'20');
  await shot('final-named-review');
  assert.equal(await page.evaluate(()=>window.unitTest.preview),undefined);
  await page.route('https://fixture.invalid/checked-label.png', r=>r.fulfill({body:labels[7].buffer,contentType:'image/png'}));
  await q('[data-review-codes] summary').click();
  await q('[data-review-image="'+codes[7]+'"]').click();
  await q('.gcb-proof img').waitFor();
  assert.equal(await q('.gcb-proof img').getAttribute('alt'),codes[7]);
  assert.equal(await page.evaluate(()=>window.unitTest.preview.photo_tracking),codes[7]);
  assert.equal((await state()).summaries.length,0);
  await shot('named-review-photo');
  await q('[data-photo-back]').click();
  await q('[data-confirm-review]').click();
  await q('[data-summary] .gl-wa').getByText(/5 boxes.*15 pieces/).waitFor();
  const after=await state();
  assert.equal(after.summaries.length,1);
  assert.equal(await page.evaluate(()=>window.unitTest.reads),3,'read the saved split after a lost reply');
  assert.equal(await q('[data-summary] [data-list=unread]').count(),0);
  assert.deepEqual(after.summaries[0].trackings,codes);
  assert.equal(after.splits.length,2);
  assert.deepEqual(after.splits.map(r=>[r.id,r.load_id,r.boxes,r.pieces]),[[id,load.id,0,20],[id,load.id,5,15]]);
  assert.equal(after.shared.length,0);
  await shot('bulk-ready');
  await close();
  console.log('PASS 20 named frames, lost receipt and edit replies, wrong row refused, 5 boxes plus 15 pieces before one summary');

  await page.evaluate(id=>window.gcCargoKit.openItem(id),id);
  await q('[data-split-line]').click();
  await q('#gcpBoxes').fill('4');
  await page.evaluate(()=>{window.unitTest.reject=true;});
  await q('[data-split-form] button').click();
  await q('[data-split-form] [role=alert]').waitFor();
  assert.ok(await q('[data-split-form] button').isDisabled());
  await q('[data-photo-back]').click();
  for(const action of ['share','wa-text','copy']) assert.ok(await q('[data-'+action+']').isDisabled());
  assert.equal(await q('[data-split-line]').count(),0);
  await page.evaluate(()=>{window.unitTest.reject=false;});
  await q('[data-refresh-line]').click();
  await q('[data-split-line]').click();
  assert.equal(await q('#gcpBoxes').inputValue(),'5');
  await q('#gcpBoxes').fill('20');
  assert.equal(await q('#gcpPieces').inputValue(),'0');
  await page.evaluate(()=>{window.unitTest.failDetails=true;});
  await q('[data-split-form] button').click();
  await page.waitForFunction(()=>window.unitTest.failedDetails);
  for (const action of ['share','wa-text','copy']) assert.ok(await q('[data-'+action+']').isDisabled());
  assert.doesNotMatch(await q('.gl-wa').innerText(),/5 boxes/);
  await page.evaluate(()=>{window.unitTest.failDetails=false;});
  await q('[data-refresh-line]').click();
  await q('[data-split-line]').waitFor();
  assert.ok(await q('[data-copy]').isEnabled());
  await q('[data-split-line]').click();
  assert.equal(await q('#gcpBoxes').inputValue(),'20');
  await q('[data-photo-back]').click();
  await close();
  await page.evaluate(id=>{window.unitTest.item.packed_parcels=2;return window.gcCargoKit.openItem(id);},id);
  assert.equal(await q('[data-split-line],[data-edit] [name=boxes],[data-edit] [name=pieces]').count(),0);
  assert.equal(await q('[data-edit] [name=item_type]').count(),1);
  await close();
  await page.evaluate(id=>{window.unitTest.item.packed_parcels=0;window.unitTest.item.pieces=3;return window.gcCargoKit.openItem(id);},id);
  assert.equal(await q('[data-edit] [name=boxes],[data-edit] [name=pieces]').count(),0,'legacy totals stay guarded');
  await close();
  await page.evaluate(id=>{window.unitTest.load.status='shipped';return window.gcCargoKit.openItem(id);},id);
  assert.equal(await q('[data-split-line]').count(),0);
  await close();
  // A manual receipt by name can override a pre-alert after confirmation.
  // With no photos the edited message still needs its original waybill.
  await page.evaluate(()=>{window.unitTest.load.status='receiving';});
  await open();
  await q('[data-nocode]').check();
  await q('#glLabel').fill(label);
  const manual='JTE300000001999';
  const beforeManual=(await state()).posts.length;
  await q('#glTrack').fill(manual);
  await q('.gl-submit').click();
  await review.waitFor();
  assert.equal(await review.getAttribute('data-reason'),'prealert');
  assert.ok((await review.innerText()).includes(customer.gc_code));
  assert.ok((await review.innerText()).includes(label));
  assert.equal((await state()).posts.length,beforeManual);
  await review.locator('[data-decision="accept"]').click();
  await q('[data-result] [data-split-line]').click();
  const sent=(await state()).posts.at(-1);
  assert.deepEqual([sent.override,sent.registered,sent.name,sent.count],['1',customer.gc_code,label,0]);
  await q('#gcpBoxes').fill(sent.boxes?'0':'1');
  await q('[data-split-form] button').click();
  await q('[data-result] .gl-wa').getByText(new RegExp(manual)).waitFor();
  await close();
  console.log('PASS protected edits during pending writes, interrupted reload, packed lines and confirmed manual receipts');
  for (const lang of ['ar','en','ckb']) {
    await setSiteLanguage(page,lang);
    await open();
    await q('[data-nocode]').check();
    await q('#glLabel').fill(label);
    await page.setViewportSize({width:lang==='en'?1280:360,height:800});
    await shot('customer-'+lang);
    await close();
  }
  assert.deepEqual(errors,[]);
  console.log('PASS stale change blocked, re-open reads committed counts, no split after dispatch, 3 languages fit');
} finally {
  await browser.close();
}
