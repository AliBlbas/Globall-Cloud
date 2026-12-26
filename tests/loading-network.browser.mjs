// Mobile scan callbacks with a simulated 450 ms response time. No credentials or live backend.
import assert from 'node:assert/strict';
import {launchStaffBrowser,openLoad,staffPage} from './harness/staff-page.mjs';
import {cargoLoadsMock} from './harness/mock-supabase.mjs';
const id='7a1f0000-0000-4000-8000-000000000054';
const labels=Array.from({length:34},(_,i)=>'JTE3000000'+String(1000+i));
const checked=new Set(),requests=[];
let inflight=false,fail=false;
const browser=await launchStaffBrowser();
try{
  const {page,context,errors}=await staffPage(browser,{tab:'loads-dubai',width:375,overrides:{
    'fn:cargo-loads':(url,req)=>{
      const view=url.searchParams.get('view'), base=cargoLoadsMock(url,req);
      if(view==='load')base.load={...base.load,id,origin:'dubai',status:'receiving'};
      // For staff of the warehouse the button works only when every carton is scanned.
      if(base.can)base.can={...base.can,role:'warehouse_uae',rates:false,money:false,erbil:false,deliver:false,origins:['dubai']};
      if(view==='loading'){
        const rows=labels.filter(x=>!checked.has(x)).map(tracking=>({tracking,gc_code:'GC-340',kind:'carrier',item_id:id}));
        return {ok:true,board:{pass:1,status:'receiving',tab:'missing',skip:0,unlabelled:0,problems:0,held:0,checked:checked.size,
          expected:labels.length,registered:labels.length,ready:checked.size===labels.length,rows}};
      }
      return base;
    }
  }});
  page.setDefaultTimeout(12000);
  await page.route('**/functions/v1/cargo-loads**',async route=>{
    const req=route.request();
    if(req.method()!=='POST')return route.fallback();
    const reply=(status,json)=>route.fulfill({status,json,headers:{'access-control-allow-origin':'*'}});
    const {action,data}=req.postDataJSON();
    assert.ok(['check_loading_batch','check_loading'].includes(action));
    assert.equal(inflight,false);inflight=true;
    const codes=data.codes||[data.tracking];
    assert.ok(codes.length<=16&&codes.length>0);
    requests.push(codes);
    await new Promise(r=>setTimeout(r,450));
    inflight=false;
    if(fail){fail=false;return reply(503,{error:'Temporary failure'})}
    const results=codes.map(code=>{
      if(!labels.includes(code))return {code,scan:{result:'other'}};
      checked.add(code);
      return {code,scan:{code,result:'loaded',pass:1,checked:checked.size,mark:id,gc:'GC-340'}};
    });
    return reply(200,data.codes?{ok:true,results}:{ok:true,scan:results[0].scan});
  });
  await page.evaluate(()=>{
    if(!navigator.mediaDevices?.getUserMedia)Object.defineProperty(navigator,'mediaDevices',{value:{getUserMedia:()=>{}}});
    window.gcLabelReader={...window.gcLabelReader,live:async opts=>{
      window.fake={opts,tones:[],pending:[],forgot:[]};
      return {el:document.body,stop(){},forget:c=>fake.forgot.push(c),setStatus:(_,tone)=>fake.tones.push(tone),
        setCount:(_,code)=>fake.pending.push(code)};
    }};
  });
  await openLoad(page,id);
  await page.locator('[data-loading-open]').click();
  await page.locator('[data-ld-list] article').first().waitFor();
  await page.locator('[data-loading] [data-live]').click();
  await page.waitForFunction(()=>!!window.fake);
  const started=Date.now();
  const burst=[...labels.slice(0,12),'OTHER1000',...labels.slice(12,32)];
  assert.ok(await page.evaluate(b=>b.every(x=>fake.opts.onCode(x)===true)&&!fake.opts.onCode(b[0]),burst));
  assert.ok(await page.evaluate(()=>!fake.tones.length&&!!fake.pending.at(-1)),'waiting is not success');
  await page.waitForFunction(()=>document.querySelector('[data-ld-state]').innerText.includes('32 / 34')&&!fake.pending.at(-1));
  assert.equal(requests.length,3);
  assert.deepEqual(requests.flat(),burst);
  assert.ok((await page.locator('[data-ld-alerts]').textContent()).includes('OTHER1000'));
  assert.ok(await page.evaluate(()=>fake.forgot.includes('OTHER1000')&&fake.tones.includes('bad')));
  console.log('33 labels in '+requests.length+' ordered requests with 450ms simulated latency each. Elapsed '+(Date.now()-started)+'ms.');
  await page.evaluate(code=>{
    Object.defineProperty(navigator,'onLine',{value:false,configurable:true});
    fake.offline=fake.opts.onCode(code);
    delete navigator.onLine;
  },labels[32]);
  assert.ok(await page.evaluate(()=>fake.offline===false));
  assert.equal(requests.length,3);
  fail=true;
  await page.evaluate(c=>fake.opts.onCode(c),labels[32]);
  await page.waitForFunction(code=>fake.forgot.includes(code),labels[32]);
  assert.equal(checked.size,32);
  assert.ok(await page.locator('[data-ld-ship]').isDisabled());
  assert.match(await page.locator('[data-ld-left]').innerText(),/^2 کارتۆن ماوە سکان بکرێت/,'only confirmed scans count in the line');
  await page.evaluate(a=>a.forEach(code=>fake.opts.onCode(code)),labels.slice(32));
  await page.waitForFunction(()=>!document.querySelector('[data-ld-ship]').disabled);
  assert.equal(checked.size,34);
  assert.equal((await page.locator('[data-ld-left]').innerText()).trim(),'هەموو کارتۆنەکان بارکران. بارەکە ئامادەی ناردنە.');
  // The field is ready for a handheld scanner again, but not within the tap: an iPhone would open its keyboard over the button.
  assert.equal(await page.evaluate(()=>{fake.opts.onClose();return document.activeElement?.id==='gcLdCode';}),false);
  await page.waitForFunction(()=>document.activeElement?.id==='gcLdCode');
  assert.equal(await page.locator('[data-ld-alerts] li').count(),1,'other-load warning survives intact');
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('✓ A queued scan is not a successful scan. Other-load and offline failures stay visible, only explicit retries complete the board.');
}finally{await browser.close()}
