// The header search must never enter a receiving or payment workflow.
import assert from 'node:assert/strict';
import {launchStaffBrowser,staffPage,setSiteLanguage} from './harness/staff-page.mjs';
import {cargoLoadsMock,staffProfile} from './harness/mock-supabase.mjs';
const browser=await launchStaffBrowser();
const id=n=>'20000000-0000-4000-8000-'+String(n).padStart(12,'0');
const code='JTE3001234567',box='GC-340-AABBCCDDEEFF-C001';
const sample={id:id(1),kind:'carrier',gc:'GC-340',load_id:id(3),load:'28-12-2026',depot:'dubai',
  tracking:code,bin:'A-02-04',condition:null};
const reads=[],details=[],unexpected=[];
function cargo(url,request){
  if(request.method()==='GET')return cargoLoadsMock(url,request);
  const {action,data}=request.postDataJSON();
  if(action!=='locate_stock'){unexpected.push(action);return {ok:false}}
  reads.push(data);
  const response={ok:true,code:data.code,page:data.page,packed:false,units:[],more:false};
  if(data.code===code)response.units=[sample];
  if(data.code==='GC-340'){
    response.units=data.page?[sample]:Array.from({length:12},(_,i)=>({...sample,id:id(30+i),tracking:'TEST-'+(7100+i)}));
    response.more=!data.page;
  }
  if(data.code==='INNER123'){
    response.units=[{...sample,kind:'sticker',tracking:box,condition:'hold'}];
    response.packed=true;
  }
  if(data.code==='INVALID123')response.units=[sample];
  return response;
}
function inventory(url,request){
  if(request.method()==='GET')return {ok:true,count:0,review:0};
  const {action,data}=request.postDataJSON();
  if(action!=='stock'){unexpected.push(action);return {ok:false}}
  details.push(data);
  return {ok:true,kind:'carrier',tab:'unit',depot:'dubai',depots:['dubai'],page:0,more:false,rows:[],
    meta:{tracking:code,bin:'A-02-04',parcel_id:sample.id,received:'2026-12-28',gc_code:sample.gc}};
}
try{
  const {page:p,context,errors,seen}=await staffPage(browser,{tab:'overview',overrides:{
    'fn:cargo-loads':cargo,'fn:business-controls':inventory,
    'fn:staff-auth-verify':{authorized:true,staff:{...staffProfile(),role:'warehouse_uae',branch:'dubai'}}
  }});
  p.setDefaultTimeout(9000);
  const dialog=p.locator('.ws-finder'),input=dialog.locator('input'),hits=dialog.locator('[data-ws-unit]');
  const open=async()=>{await p.locator('.ws-search').click();await input.waitFor()};
  const send=async value=>{await input.fill(value);await input.press('Enter')};
  const check=async name=>{
    assert.deepEqual(await dialog.locator('button,span,strong,small,.ws-results').evaluateAll(els=>els.filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2)
      .map(e=>[e.className,e.scrollWidth,e.clientWidth])),[]);
    if(process.env.GC_SHOTS)await p.screenshot({path:process.env.GC_SHOTS+'/stock-'+name+'.png'});
  };
  for(const [lang,width] of [['ckb',390],['ar',320],['en',1080]]){
    await setSiteLanguage(p,lang);await p.setViewportSize({width,height:844});await open();
    const before=reads.length;
    await input.fill('JTE٣٠٠۱۲۳۴۵۶۷');
    assert.equal(reads.length,before);
    await input.press('Enter');await hits.first().waitFor();
    assert.deepEqual(reads.at(-1),{code,page:0});
    assert.match(await hits.innerText(),/A-02-04/);
    await check(lang);
    await input.fill('gc ٣٤٠');await dialog.locator('[data-ws-stock]').click();
    await dialog.locator('[data-ws-stock-page="1"]').waitFor();
    assert.equal(await hits.count(),12);
    await dialog.locator('[data-ws-stock-page="1"]').click();
    await dialog.locator('[data-ws-stock-page="0"]').waitFor();
    assert.equal(await hits.count(),1);
    await send('INNER123');await hits.filter({hasText:box}).first().waitFor();
    await check(lang+'-packed');
    await input.press('Escape');await dialog.waitFor({state:'detached'});
  }
  await open();await send('INVALID123');
  await dialog.getByText('Could not verify',{exact:false}).waitFor();
  assert.equal(await hits.count(),0);
  await send('NOTHERE1');await dialog.getByText('No matching stock',{exact:false}).waitFor();
  // A keyboard scanner may be configured to end with Tab.
  await input.fill('');
  await input.pressSequentially(code);await input.press('Tab');
  await hits.filter({hasText:code}).waitFor();
  assert.equal(await input.evaluate(x=>x===document.activeElement),true);
  // Exercise the camera hand-off without capturing an image or using a real device.
  await p.evaluate(()=>{
    window.stops=0;
    window.gcLabelReader.live=async opts=>{
      const el=document.createElement('div');
      el.innerHTML='<button class="gc-lr-done">Done</button>';opts.host.append(el);
      window.readCode=opts.onCode;
      return {el,stop(){el.remove();window.stops++;opts.onClose()}};
    };
  });
  await dialog.locator('[data-ws-camera]').click();
  await dialog.locator('.gc-lr-done').waitFor();
  await p.evaluate(()=>window.readCode('INNER123'));
  await hits.filter({hasText:box}).waitFor();
  assert.equal(await p.evaluate(()=>window.stops),1);
  assert.equal(await input.inputValue(),'INNER123');
  await p.evaluate(()=>{window.gcLabelReader.live=async()=>{throw Error('camera_unavailable')}});
  await dialog.locator('[data-ws-camera]').click();
  await dialog.getByText('Camera unavailable',{exact:false}).waitFor();
  // A slow reply for the previous scan cannot replace the next scan.
  let release,received;
  const arrived=new Promise(done=>{received=done});
  const hold=new Promise(done=>{release=done});
  await p.route('**/functions/v1/cargo-loads',async route=>{
    const req=route.request();
    if(req.method()!=='POST'||req.postDataJSON().data?.code!=='SLOW123')return route.fallback();
    received();await hold;
    await route.fulfill({headers:{'access-control-allow-origin':'*'},json:{ok:true,code:'SLOW123',page:0,more:false,
      packed:false,units:[{...sample,tracking:'SLOW123'}]}});
  });
  await send('SLOW123');await arrived;
  await send(code);await hits.first().waitFor();
  const reply=p.waitForResponse(r=>r.request().method()==='POST'&&r.request().postData()?.includes('SLOW123'));
  release();await (await reply).finished();
  assert.match(await hits.innerText(),new RegExp(code));
  await hits.click();
  await p.locator('[data-work=inventory] [data-move]').waitFor();
  assert.equal(details.at(-1).parcel,sample.id);
  assert.equal(details.at(-1).depot,'dubai');
  assert.equal(await dialog.count(),0);
  assert.ok(seen.every(entry=>!entry.includes(code)));
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);await context.close();
  const other=await staffPage(browser,{tab:'overview',overrides:{
    'fn:staff-auth-verify':{authorized:true,staff:{...staffProfile(),role:'finance'}}
  }});
  await other.page.locator('.ws-search').click();
  await other.page.locator('.ws-finder input').waitFor();
  assert.equal(await other.page.locator('[data-ws-stock],[data-ws-camera]').count(),0);
  await other.context.close();
  console.log('Stock finder: three languages, GC paging, exact tracking, packed carton, scope, stale reply, no writes.');
}finally{await browser.close()}
