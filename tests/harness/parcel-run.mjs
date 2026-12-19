// Optional reproducible trial using the live scanner, actual decoder and OCR.
// Frames are synthetic. Supabase is intercepted by the caller, including writes.
import assert from 'node:assert/strict';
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
      assert.equal(posts.at(-1).owner,selected);assert.equal(posts.at(-1).sentImage,false);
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
