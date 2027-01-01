// Optional reproducible trial using the live scanner, actual decoder and OCR.
// Frames are synthetic. Supabase is intercepted by the caller, including writes.
import assert from 'node:assert/strict';

// A small stamp in the margin of each synthetic camera frame encodes its
// unique three-digit suffix. Check the actual JPEG handed to fetch, so an
// earlier/later exposure cannot pass just because a file was attached.
export async function watchPhotos(page) {
  await page.evaluate(()=>{
    window.markTrialFrame=(ctx,code)=>{
      ctx.save();
      for(let bit=0;bit<10;bit++){
        ctx.fillStyle=(Number(code.slice(-3))>>bit)&1?'#ddd':'#333';
        ctx.fillRect(40+bit*32,40,24,24);
      }
      ctx.restore();
    };
    window.trialPhotos=[];
    const send=window.fetch;
    window.fetch=(url,options)=>{
      const form=options?.body;
      if(form instanceof FormData && form.has('tracking_number')){
        options.signal?.addEventListener('abort',()=>console.warn('Trial receipt expired',form.get('tracking_number')),{once:true});
        window.trialPhotos.push({code:form.get('tracking_number'),id:form.get('expected_customer_id'),
          pieces:form.get('pieces'),boxes:form.get('boxes'),files:form.getAll('photos')});
      }
      return send.call(window,url,options);
    };
  });
}

export async function verifyPhotos(page,posts,selected) {
  const photos=await page.evaluate(async()=>{
    const canvas=document.createElement('canvas');
    canvas.width=864;canvas.height=1536;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const rows=[];
    for(const {files,...receipt} of window.trialPhotos){
      if(files.length!==1 || files[0].type!=='image/jpeg') throw Error('Expected one JPEG per parcel');
      const img=new Image();
      img.src=URL.createObjectURL(files[0]);
      try{
        await img.decode();
        ctx.drawImage(img,0,0,canvas.width,canvas.height);
        const strip=ctx.getImageData(0,52,360,1).data;
        let stamp=0;
        for(let bit=0;bit<10;bit++) if(strip[4*(52+bit*32)]>128) stamp|=1<<bit;
        rows.push({...receipt,stamp});
      }finally{URL.revokeObjectURL(img.src);}
    }
    return rows;
  });
  assert.deepEqual(photos,posts.map(({code})=>({code,id:selected,pieces:'1',boxes:'0',stamp:Number(code.slice(-3))})));
  console.log('✓ Every JPEG matches its scanned waybill, customer and piece count',photos.length);
}

export async function runLabels({page,posts,dialog,button,label,longLabel,errors,selected}) {
  const rows=[],seen=new Set();
  assert.ok(['GC-244','GC-340'].includes(selected));
  const angles=[0,2,-2,4,-4,0,-3,3,1,-1,5,-5,0,180,2,-2,3,0,-1,1];
  const percentile=(sorted,v)=>sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*v)-1)];
  for(let i=0;i<100;i++) {
    const jt=i%2===1,number=String(i+100),code=jt?'JTE300000000'+number:'49000000000'+number;
    const n=Math.floor(i/2)%10,owner=n===9?'':n===8?selected+'1':n===6||n===7?'GC-240':selected;
    const turn=angles[(i+Math.floor(i/20))%angles.length];
    const before=posts.length,t0=Date.now();
    if(jt)await longLabel(code,owner.toLowerCase(),turn);
    else await label(code,owner,{turn});
    try{
      await page.waitForFunction(prev=>!!document.querySelector('.gc-lr-review[open]')||
        Number(document.querySelector('#glModal [data-count]')?.textContent)>prev,before,{timeout:18000});
    }catch{
      console.log('Unread label',i,jt?'J&T':'iMile',turn);
      throw Error('Fixture not decoded before timeout');
    }
    const ms=Date.now()-t0,asked=await dialog.isVisible();
    let read='',reason='';
    if(asked){
      assert.equal(posts.length,before,'Nothing may post during review');
      assert.equal(await dialog.locator('.gc-lr-number bdi').textContent(),code);
      reason=await dialog.getAttribute('data-reason');
      read=await dialog.locator('.gc-lr-pair div:first-child bdi').textContent();
      assert.equal(await dialog.locator('.gc-lr-pair div:last-child bdi').textContent(),selected);
      await button('skip').click();
      await dialog.waitFor({state:'hidden'});
    }else{
      assert.equal(owner,selected,'A blank or different label went through');
      assert.equal(posts.length,before+1);
      assert.equal(posts.at(-1).code,code,'Wrong barcode selected');
      assert.equal(posts.at(-1).owner,selected);assert.equal(posts.at(-1).sentImage,true);
      assert.equal(posts.at(-1).observed,selected);
      assert.equal(posts.at(-1).reason,'match');
      assert.equal(posts.at(-1).decision,'accepted');
      read=owner;
    }
    assert.ok(!seen.has(code));seen.add(code);
    const outcome=asked?owner?read===owner?'identified':'unverified':'blank':'ok';
    rows.push({jt,turn,ms,owner,asked,read,reason,outcome});
    if(outcome==='unverified'||owner===selected&&asked)console.log('review',i,{jt,turn,owner,read,reason,ms});
    if((i+1)%10===0)console.log(i+1,'scanned',posts.length,'synthetic receipts');
  }
  const times=rows.map(x=>x.ms).sort((a,b)=>a-b);
  const totals={
    selected,engine:process.env.GC_BROWSER_ENGINE||'chromium',total:rows.length,automatic:posts.length,
    same:rows.filter(x=>x.owner===selected).length,
    otherPrompt:rows.filter(x=>x.asked&&x.owner&&x.owner!==selected).length,
    blankPrompt:rows.filter(x=>x.asked&&!x.owner).length,
    correctlyRead:rows.filter(x=>x.owner&&x.read===x.owner).length,
    medianMs:percentile(times,.5),p95Ms:percentile(times,.95),maxMs:times.at(-1),
    printed:rows.filter(x=>x.owner).length,errors:errors.length,
  };
  console.log('Label trial',JSON.stringify(totals));
  assert.equal(seen.size,100);
  assert.equal(totals.otherPrompt,30);assert.equal(totals.blankPrompt,10);
  assert.deepEqual(errors,[]);
  assert.equal(totals.automatic,totals.same,'Clear matching synthetic labels must pass without a second question');
  assert.equal(totals.correctlyRead,totals.printed,'All printed fixture codes should be read in full');
}

// GC_PARCEL_RUN=burst node tests/cargo-customer-check.browser.mjs
// The first receipt cannot finish while the other parcels are scanned.
// The only inputs are generated labels and the staffPage network mocks.
export async function runBurst({page,posts,dialog,button,label,longLabel,errors,selected}) {
  assert.ok(['GC-244','GC-340'].includes(selected));
  const expected = [], timings = [], requests = [];
  const path = '**/functions/v1/cargo-loads**';
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const block = async route => {
    const req = route.request();
    if (req.method() === 'POST' && req.headers()['content-type']?.startsWith('multipart/')) {
      requests.push((req.postData() || '').match(/name="tracking_number"\r\n\r\n([^\r]*)/)?.[1]);
      await gate;
    }
    return route.fallback();
  };
  await page.route(path,block);
  const pending = page.locator('.gc-lr-pending bdi');
  const began = Date.now();
  try {
    for (let i=0; i<12; i++) {
      const code = (i % 2 ? 'JTE300000000' : '49000000000') + (810 + i);
      const start = Date.now();
      const turn = [0,2,-3,1,-2,3][i%6];
      if (i % 2) await longLabel(code, selected.toLowerCase(), turn);
      else await label(code, selected, {turn});
      await page.waitForFunction(value => document.querySelector('.gc-lr-pending bdi')?.textContent === value ||
        document.querySelector('.gc-lr-review[open]') != null,code,{timeout:12000});
      timings.push(Date.now()-start);
      assert.equal(await dialog.count(),0);
      assert.equal(await pending.innerText(),code);
      assert.equal(await page.locator('.gc-lr-live-status.ok,.gc-lr-matched').count(),0);
      expected.push(code);
      if (i === 3 || i === 9) {
        await label(expected[0],selected);
        await page.waitForTimeout(380);
        assert.equal(await pending.innerText(),code,'a repeat must not replace a waiting receipt');
      }
      if (i === 6) {
        const other = 'GC-240';
        await label('49000000000899', other);
        await dialog.waitFor({timeout:10000});
        assert.equal(await dialog.getAttribute('data-reason'),'other');
        assert.deepEqual(await dialog.locator('.gc-lr-pair bdi').allTextContents(),[other,selected]);
        await button('skip').click();
        await dialog.waitFor({state:'detached'});
      }
    }
    const queuedMs = Date.now()-began;
    assert.equal((await page.locator('#glModal [data-count]').textContent()).trim(),'0');
    assert.deepEqual(requests,[expected[0]],'the network queue is ordered');
    assert.equal(posts.length,0);
    assert.match(await page.locator('.gc-lr-live-count').innerText(),/⏳\s*12/);
    await page.waitForFunction(async ({n,selected}) => {
      const db = await new Promise((resolve,reject) => {
        const req = indexedDB.open('gc-receive-v1');
        req.onsuccess = () => resolve(req.result); req.onerror = reject;
      });
      try {
        const all = await new Promise((resolve,reject) => {
          const req = db.transaction('jobs').objectStore('jobs').getAll();
          req.onsuccess = () => resolve(req.result); req.onerror = reject;
        });
        return all.length === n && all.every(r => r.cipher instanceof ArrayBuffer && !r.form &&
          !JSON.stringify(r).includes(selected));
      } finally { db.close(); }
    },{n:expected.length,selected},{timeout:5500,polling:120});
    console.log('Releasing the simulated server after',Date.now()-began,'ms');
    release();
    await page.waitForFunction(n => Number(document.querySelector('#glModal [data-count]')?.textContent)===n,
      expected.length,{timeout:12000});
    await pending.waitFor({state:'detached'});
    assert.deepEqual(requests,expected);
    assert.deepEqual(posts.map(p=>p.code),expected);
    assert.ok(posts.every(p=>p.owner===selected && p.observed===selected && p.reason==='match'
      && p.decision==='accepted' && !p.force && p.sentImage));
    assert.ok((await page.locator('.gc-lr-live-status.ok').innerText()).includes(expected.at(-1)));
    await page.locator('.gc-lr-done').click();
    await page.waitForFunction(() => window.fakeTrack.readyState === 'ended');
    assert.deepEqual(errors,[]);
    console.log('✓ 12 receipts queued before the first reply. Two repeats and one mismatch excluded. All 12 confirmed once in order',
      {selected,queuedMs,medianMs:timings.sort((a,b)=>a-b)[5]});
  } finally {
    release();
    await page.unroute(path,block);
  }
}
