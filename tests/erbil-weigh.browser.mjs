// The staff harness blocks writes to the live system. Everything below is synthetic.
import assert from 'node:assert/strict';
import {launchStaffBrowser,openLoad,setSiteLanguage,staffPage} from './harness/staff-page.mjs';
import {cargoLoadsMock} from './harness/mock-supabase.mjs';

const browser=await launchStaffBrowser();
const id=n=>'7a1f0000-0000-4000-8022-0000000000'+String(n).padStart(2,'0');
const L='7a1f0000-0000-4000-8000-000000000053', SEA='7a1f0000-0000-4000-8000-0000000000c1';
const fresh=()=>[
  ['GC-1005','Shilan','SHEIN',4,null,1.5],['GC-1044','Aras <img src=x>','C.O.S',2,null,4],
  [null,'HIPER CO','CAR PART',6,null,null],['GC-1012','Rebin','IHERB',1,2.1,10],
].map(([gc,name,type,boxes,kg,rate],n)=>({id:id(n),load_id:L,directory_customer_id:gc&&'c0000000-0000-4000-8000-0000000010'+n,
  gc_code:gc,customer_label:name,item_type:type,boxes,pieces:9,dubai_weight_kg:[14,8,null,2.3][n],weight_kg:kg,cbm:null,billing_unit:'kg',
  cartons_in_erbil:n===1?1:boxes,cartons_expected:boxes,
  rate_usd_per_kg:rate,amount_usd:(kg||0)*(rate||0),dubai_received_dates:[],erbil_arrived_at:kg?'2026-12-20T09:00:00Z':null,
  delivered_at:null,payment_status:'unpaid'}));
const contact={[id(0)]:{whatsapp_phone:'+9647500000000',has_account:true},[id(1)]:{whatsapp_phone:'+9647511111111',has_account:false}};
const field=(form,name)=>form.match(new RegExp('name="'+name+'"\\r\\n\\r\\n([^\\r]*)'))?.[1]??null;

async function open({money=true,tab='loads-erbil',width=390,load=L}={}){
  let items=fresh(), fail=null, hold=null, reads=0;
  const posts=[];
  const redact=out=>{
    if(money)return out;
    const {rate_usd_per_kg,amount_usd,...rest}=out;return rest;
  };
  const fixture=(url,req)=>{
    const out=cargoLoadsMock(url,req);
    if(!money&&out.can)Object.assign(out,{can:{...out.can,role:'warehouse_erbil',money:false,rates:false,origins:[],dubai:false,manage:false}});
    if(url.searchParams.get('view')==='load'&&url.searchParams.get('id')===L){
      reads++;
      out.items=items.map(redact);
      if(!money)out.summary={types:[],total:{lines:4,customers:4,boxes:13,pieces:36,weight_kg:2.1,billing_unit:'kg',unweighed:3}};
    }
    return out;
  };
  const {page:p,errors,context}=await staffPage(browser,{tab,width,overrides:{'fn:cargo-loads':fixture}});
  p.setDefaultTimeout(10000);
  await p.route('**/functions/v1/cargo-loads**',async r=>{
    const req=r.request();
    if(req.method()!=='POST'||!req.headers()['content-type']?.startsWith('multipart/'))return r.fallback();
    const form=req.postDataBuffer().toString('utf8');
    const sent={action:field(form,'action'),item:field(form,'item_id'),kg:field(form,'weight_kg'),cbm:field(form,'cbm'),rate:field(form,'rate_usd_per_kg'),
      photos:(form.match(/name="photos"/g)||[]).length};
    posts.push(sent);
    if(hold)await hold;
    const respond=(status,json)=>r.fulfill({status,json,headers:{'access-control-allow-origin':'*'}});
    if(fail){const f=fail;fail=null;return respond(f,{error:'Internal server error'});}
    const it=items.find(x=>x.id===sent.item);
    if(!it){
      return respond(200,{ok:true,item:{id:sent.item,load_id:SEA,weight_kg:sent.kg&&Number(sent.kg),cbm:Number(sent.cbm),billing_unit:'cbm',
        rate_usd_per_kg:180,amount_usd:Number(sent.cbm)*180,erbil_arrived_at:'2026-12-24T09:00:00Z'},load:{id:SEA,load_code:'CN-SEA-1',status:'arrived'},
        customer:null,notification:{linked:false,queued:false},whatsapp_text:'x'});
    }
    if(sent.rate)it.rate_usd_per_kg=Number(sent.rate);
    it.weight_kg=Number(sent.kg);it.erbil_arrived_at='2026-12-24T09:00:00Z';it.amount_usd=Math.round(it.weight_kg*(it.rate_usd_per_kg||0)*100)/100;
    const who=contact[it.id]||null;
    return respond(200,{ok:true,item:redact(it),load:{id:L,load_code:'53',status:'arrived'},customer:who,
      notification:{linked:!!who?.has_account,queued:!!who?.has_account},whatsapp_text:'Globall Cloud | '+(it.gc_code||it.customer_label)});
  });
  await openLoad(p,load);
  await p.locator('[data-weigh-open]').waitFor();
  const list=p.locator('[data-weigh-list]:not([aria-busy])');
  const row=n=>list.locator('[data-wg-row="'+id(n)+'"]');
  return {p,errors,context,posts,list,row,items:()=>items,reads:()=>reads,failNext:s=>{fail=s},holdOn:x=>{hold=x}};
}

try{
  // A manager: type, Enter, next line.
  {
    const t=await open(), {p,list,row,posts}=t;
    assert.match(await p.locator('[data-weigh-open]').innerText(),/3/);
    await p.locator('[data-weigh-open]').click();
    await row(0).waitFor();
    assert.deepEqual(await list.locator('[data-wg-row]:visible').evaluateAll(r=>r.map(x=>x.dataset.wgRow)),[id(0),id(1),id(2)]);
    assert.equal(await list.locator('img').count(),0);
    assert.match(await list.locator('[data-wg-tab=left]').innerText(),/3/);
    assert.match(await list.locator('[data-wg-tab=done]').innerText(),/1/);
    const kg=n=>row(n).locator('[data-wg-kg]');
    assert.equal(await kg(0).evaluate(x=>x===document.activeElement),true);

    // Kurdish digits and a decimal comma are the same number; the amount is shown before saving.
    const gap=n=>row(n).locator('[data-weight-gap]');
    assert.equal(await gap(0).textContent(),'');
    await kg(0).fill('١٤٫٠٠');
    assert.equal(await gap(0).textContent(),'');
    await kg(0).fill('13,99');
    assert.match(await gap(0).innerText(),/−0\.01 kg/);
    await kg(0).fill('wrong');
    assert.equal(await gap(0).textContent(),'');
    assert.equal(posts.length,0);
    await kg(0).fill('\u0661\u0664\u066b\u0662');
    assert.match(await gap(0).innerText(),/\+0\.2 kg/);
    assert.match(await row(0).locator('[data-wg-sum]').innerText(),/14\.2 kg.*1\.5\$.*21\.30\$/);
    // 0.525 is billed as 0.53, as the database rounds it.
    await kg(0).fill('0.35');
    assert.match(await row(0).locator('[data-wg-sum]').innerText(),/0\.53\$/);
    await kg(0).fill('14,2');
    assert.match(await row(0).locator('[data-wg-sum]').innerText(),/21\.30\$/);
    await kg(0).press('Enter');
    await row(0).locator('[data-wg-saved]').waitFor();
    assert.deepEqual(posts,[{action:'erbil_arrive',item:id(0),kg:'14.2',cbm:null,rate:null,photos:0}]);
    assert.equal(await kg(1).evaluate(x=>x===document.activeElement),true);
    const saved=await row(0).innerText();
    assert.match(saved,/14\.2 kg/);assert.match(saved,/21\.30\$/);assert.match(saved,/کڕیار ئاگادار کرایەوە/);
    assert.match(await gap(0).textContent(),/\+0\.2 kg/);
    assert.match(await list.locator('[data-wg-tab=left]').innerText(),/2/);
    assert.match(await list.locator('[data-wg-tab=done]').innerText(),/2/);

    // Nothing, a word, zero and a minus are not weights.
    for(const wrong of ['','abc','0','-3','1.2.3']){
      await kg(1).fill(wrong);await row(1).locator('[type=submit]').click();
      await row(1).locator('[data-wg-note].bad').waitFor();
      assert.equal(posts.length,1,wrong);
    }
    // 1420 kg in 2 cartons: a second press is needed, and changing the number asks again.
    await kg(1).fill('1420');await kg(1).press('Enter');
    assert.equal(await gap(1).textContent(),'','only part of this row has arrived');
    await row(1).locator('[data-wg-note].warn').waitFor();
    await kg(1).fill('1421');await kg(1).press('Enter');
    assert.equal(posts.length,1);
    await kg(1).fill('14.2');
    // A photo of the wrong goods can be taken away before it reaches the customer.
    const photo={name:'a.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==','base64')};
    const camera=row(1).locator('input[type=file]'), thumbs=row(1).locator('.gl-thumb');
    await camera.setInputFiles([photo,photo]);
    await thumbs.nth(1).waitFor();
    await thumbs.nth(1).locator('button').click();
    assert.equal(await thumbs.count(),1);
    await thumbs.locator('button').click();
    assert.equal(await thumbs.count(),0);

    // Saving at once still waits for the photo. A failed save keeps the weight and the photo, and says whose it was.
    await p.evaluate(()=>{window.gcMedia={...window.gcMedia,shrinkImage:f=>new Promise(r=>setTimeout(()=>r(f),400))}});
    t.failNext(503);
    await camera.setInputFiles(photo);
    await row(1).locator('[type=submit]').click();
    await row(1).locator('[data-wg-note].bad').waitFor();
    await p.locator('.toast',{hasText:'GC-1044'}).waitFor();
    assert.equal(await kg(1).inputValue(),'14.2');
    await row(1).locator('[type=submit]').click();
    await row(1).locator('[data-wg-saved]').waitFor();
    assert.deepEqual(posts.slice(1).map(x=>[x.kg,x.photos]),[['14.2',1],['14.2',1]]);
    // No account: the ready WhatsApp message.
    await p.evaluate(()=>{window.opened=[];window.open=u=>{window.opened.push(u)};navigator.share=undefined;navigator.canShare=undefined;});
    await row(1).locator('[data-wg-wa]').click();
    await p.waitForFunction(()=>window.opened.length===1);
    assert.match(await p.evaluate(()=>window.opened[0]),/^https:\/\/wa\.me\/9647511111111\?text=.*GC-1044/);

    // The chosen list is visible in both themes.
    for(const theme of ['light','dark']){
      await p.evaluate(x=>{document.documentElement.dataset.gcTheme=x},theme);
      await p.waitForFunction(()=>{
        const look=x=>{const s=getComputedStyle(document.querySelector('[data-wg-tab='+x+']'));return s.backgroundColor+s.borderColor;};
        return look('left')!==look('done');
      });
    }

    // No price anywhere: the weight is saved and the manager can set one in the same row. No phone: staff are told.
    assert.deepEqual(await list.locator('[data-wg-rate]').evaluateAll(x=>x.map(e=>e.closest('[data-wg-row]').dataset.wgRow)),[id(2)]);
    const end=list.locator('[data-wg-end]');
    assert.equal(await end.count(),0,'One line is left');
    await kg(2).fill('41.5');await kg(2).press('Enter');
    await row(2).locator('[data-wg-price]').waitFor();
    // The last line is saved: the window says that everything is weighed, wherever the list is scrolled.
    await end.waitFor();
    for(const [width,height] of [[320,568],[390,844]]){
      await p.setViewportSize({width,height});
      for(const n of [0,2]){
        await row(n).evaluate(x=>x.scrollIntoView({block:'center'}));
        const box=await end.locator('button').boundingBox();
        assert(box.y>0&&box.y+box.height<=height&&box.height>=44&&box.width>width*.7,'The way out is on the screen '+JSON.stringify([width,n,box]));
      }
    }
    for(const [code,text] of [['ar','تم وزن كل البضائع. إغلاق'],['en','All goods are weighed. Close'],['ckb','هەموو کاڵاکان کێشراون. داخستن']]){
      await setSiteLanguage(p,code);
      await p.waitForFunction(x=>document.querySelector('[data-wg-end]').innerText.replace(/\s+/g,' ').trim()===x,text);
    }
    // A price is still missing, so that is the coloured button.
    assert.equal(await end.locator('.btn.primary').count(),0);
    assert.match(await row(2).innerText(),/نرخی ئەم جۆرە دیاری نەکراوە/);
    assert.match(await row(2).innerText(),/ژمارەی مۆبایلی کڕیار تۆمار نەکراوە/);
    assert.equal(await row(2).locator('[data-wg-wa]').count(),0);
    await row(2).locator('[data-wg-price]').click();
    assert.equal(await end.count(),0,'A line is open again');
    const rate=row(2).locator('[data-wg-rate]');
    assert.equal(await rate.evaluate(x=>x===document.activeElement),true);
    await rate.fill('x');await rate.press('Enter');
    await row(2).locator('[data-wg-note].bad').waitFor();
    assert.deepEqual([posts.length,posts.at(-1).rate],[4,null]);
    // 200$ for a kilo is as odd as a wrong weight.
    await rate.fill('200');await rate.press('Enter');
    await row(2).locator('[data-wg-note].warn').waitFor();
    assert.equal(posts.length,4);
    await rate.fill('\u0662');
    assert.match(await row(2).locator('[data-wg-sum]').innerText(),/41\.5 kg.*2\$.*83\.00\$/);
    await rate.press('Enter');
    await row(2).locator('[data-wg-saved]',{hasText:'83.00$'}).waitFor();
    assert.deepEqual([posts.length,posts.at(-1).kg,posts.at(-1).rate],[5,'41.5','2']);
    assert.equal(await row(2).locator('[data-wg-price],[data-wg-rate]').count(),0);

    // Correct a weight.
    await list.locator('[data-wg-tab=done]').click();
    assert.equal(await list.locator('[data-wg-row]:visible').count(),4);
    await end.waitFor();
    await row(3).locator('[data-wg-edit]').click();
    assert.equal(await end.count(),0);
    assert.equal(await kg(3).inputValue(),'2.1');
    await kg(3).fill('2.4');await kg(3).press('Enter');
    await row(3).locator('[data-wg-saved]',{hasText:'2.4 kg'}).waitFor();
    assert.equal(posts.at(-1).kg,'2.4');
    await list.locator('[data-wg-tab=left]').click();
    await end.waitFor();
    assert.equal(await list.getByText('هەموو کاڵاکان کێشراون.').filter({visible:true}).count(),1,'Said once');

    // Closing draws the load again.
    const before=t.reads();
    await end.locator('button').click();
    await p.waitForFunction(()=>!document.querySelector('[data-weigh-open]')?.textContent.match(/[0-9]/));
    assert.equal(t.reads(),before+1);
    // Opened again with nothing to weigh: the list says so, there is nothing to finish.
    await p.locator('[data-weigh-open]').click();
    await list.locator('[data-wg-empty]',{hasText:'هەموو کاڵاکان کێشراون.'}).waitFor();
    assert.equal(await end.count(),0);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }
  // Erbil staff: the line button opens the list on that line, and there is no price in it.
  {
    const t=await open({money:false}), {p,list,row,posts}=t;
    await p.locator('[data-weigh-line="'+id(1)+'"]').click();
    await row(1).waitFor();
    const kg=row(1).locator('[data-wg-kg]');
    await p.waitForFunction(x=>document.activeElement?.closest('[data-wg-row]')?.dataset.wgRow===x,id(1));
    await kg.fill('5');
    let release;t.holdOn(new Promise(r=>{release=r}));
    await kg.press('Enter');
    await p.waitForFunction(()=>document.querySelector('[data-wg-row] [type=submit]:disabled'));
    await row(1).locator('[type=submit]').click({force:true});
    t.holdOn(null);release();
    await row(1).locator('[data-wg-saved]').waitFor();
    assert.equal(posts.length,1);
    assert.doesNotMatch(await list.innerText(),/\$|IQD|نرخ/);
    assert.equal(await list.locator('[data-wg-rate],[data-wg-price],[data-wg-sum]').count(),0);
    // Another person signs in on the same phone: the list closes and nothing is sent.
    await row(0).locator('[data-wg-kg]').fill('9');
    await p.evaluate(()=>{window.gcStaffIdentity={id:'other'};window.dispatchEvent(new Event('gc:staff-verified'))});
    await list.waitFor({state:'detached'});
    assert.equal(posts.length,1);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }
  // From a scan to its weight, and straight back to scanning.
  {
    const t=await open({money:false}), {p,list,row}=t;
    await p.route('**/functions/v1/cargo-loads**',r=>{
      const req=r.request(), body=req.method()==='POST'&&req.headers()['content-type']?.includes('json')?req.postDataJSON():{};
      if(!body.action?.startsWith('erbil_scan'))return r.fallback();
      const cartons={expected:4,registered:4,in_erbil:1,missing:3,unlabelled:0,delivered:0,complete:false,not_scanned:[]};
      const reply={ok:true,status:200,scan:{tracking_number:'GC-T-1',kind:'sticker',carton_no:1,carton_total:4,first_scan:true,scanned_at:'2026-12-24T09:00:00Z'},
        item:t.items()[0],load:{id:L,load_code:'53',status:'arrived'},cartons,weigh_needed:true,notification:null,other_load:false,
        load_cartons:{expected:13,in_erbil:1,lines:4,lines_complete:0,lines_unknown:0,receipt_status:'partial'}};
      return r.fulfill({json:body.data?.codes?{ok:true,results:body.data.codes.map(()=>reply)}:reply,headers:{'access-control-allow-origin':'*'}});
    });
    await p.locator('[data-op=erbilScan]').first().click();
    await p.locator('#gcoScanCode').fill('GC-T-1');await p.locator('#gcoScanCode').press('Enter');
    await p.locator('#glModal [data-weigh]').click();
    await row(0).waitFor();
    await p.waitForFunction(x=>document.activeElement?.closest('[data-wg-row]')?.dataset.wgRow===x,id(0));
    await list.locator('[data-wg-back]').click();
    await p.locator('#gcoScanCode').waitFor();
    assert.equal(await list.count(),0);
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }
  // Sea loads are measured in CBM; the weight is optional.
  {
    const t=await open({load:SEA}), {p,list,posts}=t;
    await p.locator('[data-weigh-open]').click();
    const row=list.locator('[data-wg-row]:visible');
    await row.first().waitFor();
    const last=list.locator('[data-wg-row="7a1f0000-0000-4000-8000-000000000202"]');
    assert.equal(await last.locator('[data-wg-kg]').inputValue(),'300');
    await last.locator('[type=submit]').click();
    await last.locator('[data-wg-note].bad').waitFor();
    assert.equal(posts.length,0);
    await last.locator('[data-wg-cbm]').fill('1.25');
    await last.locator('[type=submit]').click();
    await last.locator('[data-wg-saved]',{hasText:'1.25 CBM'}).waitFor();
    assert.deepEqual([posts[0].cbm,posts[0].kg],['1.25','300']);
    assert.equal(await list.locator('[data-wg-end] .btn.primary').innerText(),'داخستن','Nothing else is left to do');
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }
  // Every language fits a small phone and a computer.
  {
    const t=await open(), {p,list,row}=t;
    await p.locator('[data-weigh-open]').click();
    await row(0).locator('[data-wg-kg]').fill('14.2');
    await row(1).locator('[data-wg-kg]').fill('1420');
    await row(1).locator('[data-wg-kg]').press('Enter');
    await row(2).locator('[data-wg-kg]').fill('41.5');
    assert.equal(await row(2).locator('[data-weight-gap]').textContent(),'','no origin kg');
    await row(2).locator('[data-wg-kg]').press('Enter');
    await row(2).locator('[data-wg-saved]').waitFor();
    await row(2).locator('[data-wg-price]').click();
    await row(0).locator('[data-wg-kg]').focus();
    for(const [lang,width] of [['ckb',390],['ar',320],['en',1280],['en',320]]){
      await setSiteLanguage(p,lang);
      await p.setViewportSize({width,height:844});
      await p.waitForTimeout(120);
      const text=await list.innerText()+await p.locator('#glModalTitle').innerText()+await list.evaluate(x=>
        [...x.querySelectorAll('[placeholder],[aria-label]')].map(e=>(e.placeholder||'')+(e.getAttribute('aria-label')||'')).join(' '));
      if(lang==='en')assert.doesNotMatch(text,/[\u0600-\u06ff]/);
      if(lang==='ar')assert.doesNotMatch(text,/[ڵڕێەکۆگ]/);
      assert.deepEqual(await list.locator('.gcwg-field bdi').evaluateAll(x=>x.filter(e=>e.offsetParent&&e.getClientRects().length!==1).map(e=>e.textContent)),[]);
      assert.deepEqual(await p.locator('#glModal .gl-modal,#glModal .gl-modal-body,.gcwg,.gcwg-row,.gcwg button')
        .evaluateAll(els=>els.filter(x=>x.clientWidth&&x.scrollWidth>x.clientWidth+2).map(x=>[x.className,x.scrollWidth,x.clientWidth]).slice(0,4)),[]);
      if(process.env.GC_WEIGH_SHOTS)await p.screenshot({path:process.env.GC_WEIGH_SHOTS+'/weigh-'+lang+width+'.png'});
    }
    assert.deepEqual(t.errors,[]);
    await t.context.close();
  }
  console.log('Erbil weighing passed: typed digits, price before saving, second press for an odd weight, lost save, photo, notice, WhatsApp, price in the row, correction, CBM, back to the scan, no prices for the warehouse, staff change and three languages.');
}finally{await browser.close()}
