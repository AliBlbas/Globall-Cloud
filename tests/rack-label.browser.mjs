import assert from 'node:assert/strict';
import {launchStaffBrowser,setSiteLanguage,staffPage} from './harness/staff-page.mjs';
const browser=await launchStaffBrowser();
const id='12345678-2222-4333-8444-555555555555',revision='12345678-2222-4333-8444-555555555556';
const item={parcel_id:id,tracking:'JTE30000000234',load_code:'DXB-17',received:'2026-12-28',gc_code:'GC-123',bin:'A-001',movement_id:revision};
const writes=[];
const service=(_,req)=>{
  if(req.method()==='GET')return {ok:true,count:0};
  const {action,data}=req.postDataJSON();
  if(action==='stock'){
    const unit=data.tab==='unit';
    return {ok:true,kind:'carrier',depot:data.depot||'dubai',depots:['dubai','hawler'],days:30,tab:data.tab||'stock',page:0,
      meta:unit?item:{total:1,no_bin:0,old:0,issues:0,unclaimed:0},rows:unit?[]:[item]};
  }
  if(action==='stock_event'||action==='stocktake'){writes.push(data);item.bin=data.bin;return {ok:true,saved:data.key}}
  return {ok:true};
};
try{
  const {page,errors,context}=await staffPage(browser,{tab:'loads-dubai',width:390,overrides:{'fn:business-controls':service}});
  page.setDefaultTimeout(15000);
  const retries=[];
  await page.route(/\/app\/stock-bin-label\.js\?/,async route=>{
    const u=new URL(route.request().url());retries.push(u.search);
    if(u.searchParams.get('gc_asset_retry')==='1')return route.fallback();
    return route.fulfill({status:404,contentType:'text/html',body:'Deployment Not Found'});
  });
  await page.locator('.ws-more-tools').click();
  await page.locator('[data-tool=inventory]').first().click();
  const dialog=page.locator('dialog[data-work=inventory]'),q=s=>dialog.locator(s);
  await page.addScriptTag({url:'/vendor/zxing-browser-0.2.1.min.js'});
  await q('[data-rack] summary').click();
  const svg=q('[data-rack-preview] svg'),rack=q('[name=rack]');
  const prepare=async code=>{
    await rack.fill(code);
    await q('[data-rack-form] [type=submit]').click();
    await svg.waitFor();
    const read=await svg.evaluate(async el=>{
      const image=new Image();
      image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(el));
      await image.decode();
      const c=document.createElement('canvas');c.width=800;c.height=1200;
      c.getContext('2d').drawImage(image,0,0,c.width,c.height);
      window.shelfFixture=c;
      return new window.ZXingBrowser.BrowserMultiFormatReader().decodeFromCanvas(c).getText();
    });
    assert.equal(read,'GCBIN:1:DUBAI:'+code.toUpperCase()+':END');
  };
  await prepare('A-019.A/ZZ_03');
  assert.match(retries[0],/^\?v=[a-f0-9]{16}$/);
  assert.deepEqual(retries,[retries[0],retries[0]+'&gc_asset_retry=1']);
  await rack.fill('bad:code');
  assert.equal(await svg.count(),0);
  assert.equal(await q('[data-rack-print]').isVisible(),false);
  await prepare('RACK-2026/01234567890123456789');
  await prepare('r1-04');
  const [file]=await Promise.all([page.waitForEvent('download'),q('[data-rack-save]').click()]);
  assert.equal(file.suggestedFilename(),'GC-BIN-R1-04.svg');
  let xml='';
  for await(const chunk of await file.createReadStream())xml+=chunk.toString();
  assert.equal(xml,await svg.evaluate(el=>new XMLSerializer().serializeToString(el)));
  assert.equal(await page.evaluate(()=>window.gcLabelReader.cleanTracking('GCBIN:1:DUBAI:R1-04:END')),'');
  for(const [lang,width] of [['ar',320],['en',1080],['ckb',390]]){
    await page.setViewportSize({width,height:820});
    await setSiteLanguage(page,lang);
    await prepare('R1-04');
    await svg.scrollIntoViewIfNeeded();
    assert.deepEqual(await q('[data-rack],.gb-form,.gb-body,.gb-cell,button').evaluateAll(els=>
      els.filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+2).map(el=>el.className)),[]);
    if(process.env.GC_SHOTS)await dialog.screenshot({path:process.env.GC_SHOTS+'/rack-'+lang+'.png'});
  }
  await page.evaluate(()=>{window.printed=0;window.print=()=>window.printed++});
  await q('[data-rack-print]').click();
  assert.equal(await page.evaluate(()=>window.printed),1);
  const printed=page.locator('#gciThermalSheet svg');
  assert.equal(await printed.count(),1);
  assert.equal(await printed.getAttribute('height'),'150mm');
  assert.equal(await printed.getAttribute('width'),'100mm');
  assert.doesNotMatch(await printed.textContent(),/JTE|GC-123/);
  await page.emulateMedia({media:'print'});
  assert.deepEqual(await page.evaluate(()=>[...document.body.children].filter(el=>el.getBoundingClientRect().height).map(el=>el.id)),['gciThermalSheet']);
  await page.emulateMedia({media:'screen'});
  await rack.fill('NEW');
  assert.equal(await printed.count(),0);
  await q('[data-unit]').click();
  const bin=q('[data-move] [name=bin]'),response=q('[data-new-bin]');
  await bin.fill('GCBIN:1:HAWLER:R1-04:END');await bin.press('Enter');
  assert.equal(await bin.inputValue(),'');
  assert.match(await response.innerText(),/کۆگایەکی تر/);
  await bin.fill('GCBIN:1:DUBAI:R1-');await bin.press('Enter');
  assert.equal(await bin.inputValue(),'');
  await bin.pressSequentially('GCBIN:1:DUBAI:B-03:ENDX');await bin.press('Enter');
  assert.equal(await bin.inputValue(),'');
  await bin.fill('GCBIN:1:DUBAI:A-99:END');
  await page.waitForFunction(()=>document.querySelector('[data-move] [name=bin]')?.value==='A-99');
  assert.equal(writes.length,0);
  await bin.fill('GCBIN:1:DUBAI:B-03:END');await bin.press('Tab');
  assert.equal(await bin.inputValue(),'B-03');
  assert.match(await response.innerText(),/B-03/);
  assert.equal(writes.length,0);
  await page.evaluate(()=>{
    const c=document.createElement('canvas'),g=c.getContext('2d');
    c.width=1024;c.height=768;g.fillStyle='white';g.fillRect(0,0,1024,768);
    g.drawImage(window.shelfFixture,0,200,800,800,140,12,744,744);
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{
      const s=c.captureStream(15);window.rackTrack=s.getVideoTracks()[0];
      let n=0;const timer=setInterval(()=>{
        if(window.rackTrack.readyState==='ended'){clearInterval(timer);return}
        g.fillStyle=++n%2?'#eee':'#edf';g.fillRect(0,0,2,2);
      },80);
      return s;
    }}});
  });
  await q('[data-bin-camera]').click();
  await page.waitForFunction(()=>document.querySelector('[data-move] [name=bin]')?.value==='R1-04',null,{timeout:20000});
  assert.equal(await page.evaluate(()=>window.rackTrack.readyState),'ended');
  assert.equal(writes.length,0);
  await bin.press('Enter');
  assert.equal(writes.length,0);
  await q('[data-move] button[type=submit]').click();
  await q('.gb-success').waitFor();
  assert.equal(writes.length,1);
  assert.deepEqual([writes[0].kind,writes[0].depot,writes[0].bin,writes[0].parcel,writes[0].move],['move','dubai','R1-04',id,revision]);
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('✓ Rack QR decoded from actual SVG and simulated camera. Wrong depot and truncated input rejected. Enter and Tab never move stock.');
}finally{await browser.close()}
