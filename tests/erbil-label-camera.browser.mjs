// The Erbil label scan with the real reader: drawn labels in front of a camera, real barcode and text reading. What the
// form does with them is tested in erbil-label-scan.browser.mjs. Names, codes and numbers are invented.
import assert from 'node:assert/strict';
import {launchStaffBrowser} from './harness/staff-page.mjs';
import {X,action,openDock,plain} from './harness/erbil-dock.mjs';

const browser=await launchStaffBrowser();
const JT=n=>'JT5201000000'+String(n).padStart(2,'0');
try{
  const {context,p,db,goods,errors}=await openDock(browser,{setup:db=>db.add({id:X,load_code:'60'})});
  await p.evaluate(id=>void window.gcErbilRegister.goods({id,load_code:'60'}),X);
  await goods.waitFor();
  await p.evaluate(()=>{
    const c=document.createElement('canvas'), g=c.getContext('2d');
    c.width=864;c.height=1152;
    window.hold=(tracking,recipient)=>{
      g.fillStyle='#9ba5ac';g.fillRect(0,0,c.width,c.height);
      if(!tracking)return;
      const bar=document.createElement('canvas');
      g.fillStyle='#fdfdfb';g.fillRect(62,90,740,970);
      g.fillStyle='#131316';
      for(const y of [200,330,620,900])g.fillRect(70,y,724,2);
      g.font='bold 44px Arial';g.fillText('J&T EXPRESS',90,160);
      g.font='bold 34px Arial';g.fillText(recipient,100,390);
      g.font='24px Arial';g.fillText('TEST WAREHOUSE / SHIPPING',100,440);g.fillText('Parcel sorting centre - SAMPLE AREA',100,480);
      JsBarcode(bar,tracking,{format:'CODE128',displayValue:false,width:4,height:120,margin:0});
      g.drawImage(bar,120,660,620,130);
      g.font='30px Arial';g.fillText(tracking,290,850);
    };
    window.hold();
    Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{
      const sensor=document.createElement('canvas'), eye=sensor.getContext('2d');
      sensor.width=c.width;sensor.height=c.height;eye.drawImage(c,0,0);
      const stream=sensor.captureStream(15), track=stream.getVideoTracks()[0];
      let n=0;
      const timer=setInterval(()=>{
        if(track.readyState==='ended')return clearInterval(timer);
        eye.drawImage(c,0,0);eye.fillStyle=++n%2?'#9aa5ac':'#9ba5ac';eye.fillRect(0,0,2,2);
      },100);
      return stream;
    }}});
  });
  await goods.locator('[data-er-camera]').click();
  const camera=p.locator('.gc-lr-live');
  await camera.locator('video').waitFor();
  assert.equal(await p.evaluate(()=>document.querySelector('#glModal').inert),true);
  for(const [code,gc] of [[JT(1),'GC-1005'],[JT(2),'GC-1044'],[JT(3),'GC-1005']]){
    await p.evaluate(([code,gc])=>window.hold(code,gc+' SAMPLE-712'),[code,gc]);
    await camera.locator('.gc-lr-live-status',{hasText:code}).waitFor({timeout:25000});
    assert.match(await plain(camera.locator('.gc-lr-live-status')),new RegExp('^✓ '+gc));
    await p.evaluate(()=>window.hold());
  }
  if(process.env.GC_SCAN_SHOTS)await p.screenshot({path:process.env.GC_SCAN_SHOTS+'/camera.png'});
  await camera.locator('.gc-lr-done').click();
  await camera.waitFor({state:'detached'});
  await goods.locator('[data-er-customer]',{hasText:'Shilan'}).waitFor();
  assert.deepEqual([await goods.locator('[data-er-drop]').evaluateAll(all=>all.map(b=>b.dataset.erDrop)),await p.locator('#gcerPieces').inputValue()],[[JT(1),JT(3)],'2']);
  await p.locator('#gcerType').fill('SHEIN');await p.locator('#gcerWeight').fill('4');
  await goods.locator('[type=submit]').click();
  await goods.locator('[data-er-last]',{hasText:'GC-1005'}).waitFor();
  assert.deepEqual(JSON.parse(action(db.posts,'erbil_register_line')[0].labels),[1,3].map(n=>({code:JT(n),carrier:'J&T',method:'barcode'})));
  assert.equal(await p.locator('#gcerGc').inputValue(),'GC-1044');
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('Erbil label camera passed: three labels of two customers, each with the customer of its own label, and one save for the first.');
}finally{await browser.close()}
