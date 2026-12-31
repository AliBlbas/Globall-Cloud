// All recipients, media and provider replies below are local fixtures.
import assert from 'node:assert/strict';
import { launchStaffBrowser, staffPage } from './harness/staff-page.mjs';

const browser = await launchStaffBrowser();
const customer = {id:'00000000-0000-4000-8000-000000000340', name:'Example', gc_code:'GC-340'};
const item = {id:'00000000-0000-4000-8000-000000000017', load_id:'00000000-0000-4000-8000-000000000054',
  gc_code:customer.gc_code, directory_customer_id:customer.id, updated_at:'2026-12-30T01:00:00Z',
  boxes:5, pieces:15, dubai_photo_count:20};
const mode = {value:'manual'};
const sent = [], writes = [], checks = [];
const records = Array.from({length:1200}, (_,i) => ({code:'GC-'+(i+1),title:'GC-'+(i+1),status:'auto'}));
const alias = {id:'pin1',code:'GC-78',title:'GC-78 Test & Parcels',status:'same',official:false};
let pinned = false;
const overrides = {
  'fn:cargo-group-photos': (_url, request) => {
    const r = request.postDataJSON();
    if (r.action === 'directory') return {customers:1200, connected:writes.length>0,
      rows:pinned?[alias,...records.filter(row=>row.code!==alias.code)]:records};
    if (r.action === 'preview' && r.source==='cloud') return {rows:[{line:1,title:'GC-340',code:'GC-340',status:'ready'}],count:1,key:'cloud'};
    if (r.action === 'preview') return {rows:r.names.map((title,i) => ({line:i+1,title, code:title.split(' ')[0],
      status:['ready','missing','ready','duplicate','duplicate'][i]})), count:2, key:'review'};
    if (r.action === 'bind') { writes.push(r); pinned = true; return {saved:2}; }
    if (r.action === 'unlink') {
      assert.equal(r.binding,alias.id);
      writes.push(r); pinned = false; return {removed:true};
    }
    if (r.action==='approve') {
      assert.equal(r.confirm,'GC-340'); mode.value='send'; return {approved:true};
    }
    if (r.action === 'review') {
      checks.push(r);
      if (mode.value==='approve') return {mode:'approval',title:'GC-340',key:'confirm',canApprove:true,hints:['…1234','…9876'],expires:Date.now()+600000};
      if (mode.value==='manual') return {title:'GC-340',mode:'manual',linked:true};
      return {title:'GC-340', mode:mode.value === 'check' ? 'check' : 'send', members:3,
        expires:Date.now()+3600000, keys:r.photos.map((_,i)=>i<2 ? null:'key-'+i), accepted:2, held:0};
    }
    if (r.action==='send') {
      sent.push(r);
      return {state:mode.value==='stop'?'unknown':'accepted'};
    }
    throw Error('unexpected action');
  },
};
try {
  const {page, errors} = await staffPage(browser, {tab:'loads-dubai', width:390, overrides});
  page.setDefaultTimeout(9000);
  const q = s => page.locator('#glModal').locator(s), btn = name => q('[data-wa-'+name+']');
  const screenshot = async name => {
    const width = await q('.gl-modal').evaluate(el => el.scrollWidth - el.clientWidth);
    assert.ok(width <= 2, name + ' overflow ' + width);
    if (process.env.TEST_ARTIFACTS) await page.screenshot({path:process.env.TEST_ARTIFACTS+'/'+process.env.GC_BROWSER_ENGINE+'-'+name+'.png'});
  };
  const view = async (width=390) => page.setViewportSize({width,height:844});
  await page.evaluate(() => {
    window.testCopy = []; window.testShare = [];
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>window.testCopy.push(text)}});
    Object.defineProperty(navigator,'canShare',{configurable:true,value:({files})=>files.length<=8});
    Object.defineProperty(navigator,'share',{configurable:true,value:async ({files})=>window.testShare.push(files.map(f=>f.name))});
  });
  await page.locator('[data-wa-manage]').click();
  await btn('results').waitFor();
  assert.equal(await q('.gcwa-list [data-copy-name]').count(),25);
  await btn('next').click();
  assert.equal(await q('.gcwa-list bdi').first().textContent(),'GC-26');
  await btn('prev').click();
  await q('.gcwa-bar input[type=search]').fill('GC-34');
  assert.deepEqual(await q('.gcwa-list bdi').allTextContents(),['GC-34']);
  await q('.gcwa-bar input[type=search]').fill('٣٤٠');
  assert.equal(await btn('cloud').isVisible(),false);
  await screenshot('wa-search');
  await q('[data-copy-name="GC-340"]').click();
  assert.deepEqual(await page.evaluate(()=>window.testCopy),['GC-340']);
  await q('.gcwa-bar input[type=search]').fill('GC-9001');
  assert.equal(await q('.gcwa-list .gcwa-row').count(),0);
  await q('.gcwa-bar input[type=search]').fill('');
  await screenshot('wa-directory');
  await btn('app').click();
  const list = 'GC-340\nGC-9001\nGC-78 Test & Parcels\nGC-21 A\nGC-21 B';
  await q('textarea').fill(list);
  await btn('preview').click();
  await btn('save').waitFor();
  assert.equal(writes.length,0);
  assert.equal(await q('[data-kind=duplicate]').count(),2);
  await view(320); await screenshot('wa-preview');
  await q('.gcwa-bar input[type=checkbox]').check();
  assert.equal(await q('.gcwa-list .gcwa-row').count(),3);
  await q('textarea').fill('GC-78');
  assert.equal(await btn('save').isVisible(),false,'edit invalidates the preview');
  await q('textarea').fill(list);
  await btn('preview').click();
  await btn('save').click();
  await q('[data-copy-name="GC-1"]').waitFor();
  assert.equal(writes.length,1); assert.equal(writes[0].key, 'review');
  await q('.gcwa-bar input[type=search]').fill('GC-78');
  await q('[data-copy-name="GC-78"]').click();
  assert.deepEqual(await page.evaluate(()=>window.testCopy),['GC-340',alias.title]);
  await q('[data-unlink]').click();
  assert.equal(await q('[data-copy-name]').count(),0);
  await btn('cancel').click();
  assert.equal(writes.length,1,'cancel must keep the link');
  await q('[data-unlink]').click();
  await q('[data-unlink]').click();
  await q('[data-copy-name="GC-1"]').waitFor();
  assert.equal(writes.length,2);
  assert.equal(writes[1].action,'unlink');
  await btn('cloud').click();
  await btn('save').waitFor();
  assert.equal(await q('.gcwa-row bdi').textContent(),'GC-340');
  assert.equal(writes.length,2,'provider discovery itself does not bind');
  await q('[data-close]').first().click();
  console.log('PASS group directory, code boundaries, Arabic digits, missing code, review and explicit save');
  await view();
  const open = async (value,coded=true) => {
    mode.value = value;
    await page.evaluate(async ({customer,item,coded}) => {
      const canvas=document.createElement('canvas'); canvas.width=300;canvas.height=240;
      const ctx=canvas.getContext('2d');ctx.fillStyle='#e9f7ff';ctx.fillRect(0,0,300,240);
      ctx.fillStyle='#123456';ctx.font='36px system-ui';ctx.fillText('GC-340',70,140);
      const blob = await new Promise(done=>canvas.toBlob(done,'image/jpeg'));
      const file = new File([blob],'box.jpg',{type:'image/jpeg'});
      const rows = Array.from({length:20},(_,i)=>({file,tracking:'JTE3000000'+String(i+1).padStart(4,'0')}));
      window.gcCargoKit.modal('Dubai','<div>Dubai</div>');
      window.gcCargoPhotos.share({actor:window.gcStaffIdentity.id,customer:coded?customer:null,
        item:coded?item:{...item,directory_customer_id:null,gc_code:null},rows,origin:'dubai'});
    },{customer,item,coded});
    if (coded && ['send','stop'].includes(value)) await btn('send').waitFor();
    else await q('[data-files]').waitFor();
  };
  await open('manual');
  await page.waitForFunction(()=>document.querySelector('.gcwa-row small')?.textContent.includes('گروپ'));
  assert.equal(await btn('send').isVisible(),false);
  await btn('copy').click();
  await screenshot('wa-phone');
  await q('[data-files]').click();
  assert.equal((await page.evaluate(()=>window.testShare[0])).length,8);
  assert.deepEqual(await page.evaluate(()=>window.testCopy),['GC-340',alias.title,'GC-340']);
  assert.equal(sent.length,0);
  await open('check');
  await page.waitForFunction(()=>document.querySelector('.gcwa-card [role=status]')?.textContent.includes('ناچالاکە'));
  assert.equal(await btn('send').isVisible(),false);
  assert.equal(sent.length,0);
  await open('approve');
  await btn('approve').waitFor();
  assert.equal(await btn('approve').isDisabled(),true);
  await q('.gcwa-proof input').fill('GC-34');
  assert.equal(await btn('approve').isDisabled(),true);
  await q('.gcwa-proof input').fill('GC-340');
  await screenshot('wa-approval');
  await btn('approve').click();
  await btn('send').waitFor();
  assert.equal(sent.length,0,'no photo on review');
  assert.equal(await q('[data-files]').isVisible(),false,'do not confuse device share with group delivery');
  assert.equal(checks.at(-1).photos.length,20);
  assert.equal(checks.at(-1).photos[19].index,19);
  assert.equal(await q('.gcwa-pending>bdi').textContent(), checks.at(-1).photos[2].tracking);
  for (let i=0;i<8;i++) await btn('after').click();
  assert.equal(await q('.gcwa-pending>bdi').textContent(), checks.at(-1).photos[10].tracking);
  await view(320); await screenshot('wa-send-small');
  await view(1180); await screenshot('wa-send-desktop');
  await view();
  await btn('send').click();
  await page.waitForFunction(()=>document.querySelector('.gcwa-card [role=status]')?.textContent.includes('20 / 20'));
  assert.deepEqual(sent.map(x=>x.photos[0].index),Array.from({length:18},(_,i)=>i+2));
  assert.ok(sent.every(x=>x.line.customer===customer.id && x.line.item===item.id && x.key==='key-'+x.photos[0].index));
  await screenshot('wa-accepted');
  await open('stop');
  await btn('send').click();
  await page.waitForFunction(()=>document.querySelector('.gcwa-card [role=status]')?.textContent.includes('پێش هەوڵدانەوە'));
  assert.equal(sent.length,19,'uncertain result stops after one attempt');
  await btn('device').click();
  assert.equal(await btn('send').isVisible(),false);
  assert.equal(await q('[data-files]').isVisible(),true);
  const before=checks.length;
  await open('send',false);
  assert.equal(await q('.gcwa-card').count(),0);
  assert.equal(checks.length,before,'no routing for a named customer without GC');
  assert.deepEqual(errors,[]);
  console.log('PASS mobile fallback, check mode, reviewed 20 images across device batches, progress, unknown and named intake');
} finally { await browser.close(); }
