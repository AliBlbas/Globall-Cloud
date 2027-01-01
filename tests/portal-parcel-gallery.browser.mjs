// Browser + real customer-self handler, with synthetic database/storage only.
import assert from 'node:assert/strict';
import {launchStaffBrowser,onlySiteGet,setSiteLanguage} from './harness/staff-page.mjs';
import {customerPayload,seedSession,installMocks} from './harness/mock-supabase.mjs';
import {edgeFunction,fixtures} from './harness/edge-function.mjs';
import {checkWaybillLayout} from './harness/waybill-layout.mjs';
import {unreadableIn} from './harness/readable.mjs';

const baseURL=new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const ask=await edgeFunction('customer-self');
const browser=await launchStaffBrowser();
const data=customerPayload(), load='55555555-5555-4555-8555-555555555555';
const labels=Array.from({length:27},(_,i)=>({
  load_id:load,load_code:'D-54',origin:'dubai',status:i===5?'receiving':'shipped',item_type:'SHEIN',
  tracking:i===25?'Y'.repeat(60):'JTE30000000'+String(i+1).padStart(4,'0'),kind:i===26?'sticker':'carrier',
  carton:i===2?'GC-PACK-A12223':null,state:i===0?'delivered':i<4?'scanned':'pending',
  stamp:'2026-12-30T10:32:00Z',stage:i===26?null:'origin',path:i===26?null:'cargo/'+load+'/dubai/photo-'+i+'.jpg',
}));
const extra=(i,row)=>({...labels[0],path:'cargo/'+load+'/dubai/photo-'+i+'.jpg',...row});
const images=[...labels.filter(r=>r.path),extra(30,{}),
  extra(31,{tracking:'REF-241',kind:null,state:'photo'}),extra(32,{tracking:null,state:'photo',stage:'erbil',kind:null})];
data.cargo_lines=[{...data.cargo_lines[0],load_id:load,load_code:'D-54',boxes:5,pieces:15,dubai_photos:[],
  erbil_photos:[],dubai_photo_count:28,erbil_photo_count:1,item_type:'SHEIN'}];
data.shipments=[];
data.profile.name='Sample';
fixtures.customer_directory=[{id:data.profile.id,gc_code:'GC-1005',auth_user_id:'cust1',is_active:true}];
fixtures.__rpcResults={gc_customer_parcels_v1:({p_user,p_customer,p_skip,p_mode,p_find})=>{
  assert.equal(p_user,'cust1'); assert.equal(p_customer,data.profile.id);
  const filtered=(p_mode==='photos'?images:labels.filter(r=>p_mode==='all'||r.state===p_mode))
    .filter(r=>[r.tracking,r.carton,r.load_code].some(c=>c?.includes(p_find)));
  return {all:27,photos:images.length,scanned:3,delivered:1,pending:23,matches:filtered.length,rows:filtered.slice(p_skip,p_skip+24)};
}};
try {
  const context=await browser.newContext({baseURL,viewport:{width:390,height:844},isMobile:true,hasTouch:true,
    reducedMotion:'reduce',serviceWorkers:'block',timezoneId:'Asia/Baghdad'});
  await context.route('**/*',onlySiteGet(baseURL));
  await context.routeWebSocket('**/*',()=>{});
  await seedSession(context,'customer');
  const page=await context.newPage(),errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(10000);
  await installMocks(page,{role:'customer',overrides:{'fn:customer-self':()=>data}});
  let fault='', release, hold;
  await page.route('**/functions/v1/customer-self',async route=>{
    const req=route.request();
    if(req.method()!=='POST'||req.postDataJSON().action!=='parcel_gallery')return route.fallback();
    const body=req.postDataJSON();
    assert.deepEqual(Object.keys(body.data).sort(),['find','mode','skip']);
    assert.ok(req.headers().authorization.startsWith('Bearer '));
    requests.push(body.data);
    const reply=await ask(body,'cust1');
    if(fault==='foreign')reply.body.customer='different-account';
    if(fault==='broken')delete reply.body.matches;
    if(fault==='delayed'){hold=new Promise(r=>{release=r;});await hold;}
    if(fault==='error')return route.abort('failed');
    await route.fulfill({status:reply.status,headers:{'access-control-allow-origin':baseURL},json:reply.body});
  });
  await page.route('https://signed.test/**',route=>{
    const num=Number(route.request().url().match(/photo-(\d+)/)?.[1]);
    assert.ok(!route.request().headers().referer);
    if(fault==='image' && !num) return route.abort('failed');
    const body='<svg width="320" height="320" xmlns="http://www.w3.org/2000/svg"><rect width="320" height="320" fill="#ccac81"/>'+
      '<rect width="280" height="73" x="22" y="122" fill="#e5c9a3"/><rect width="190" height="225" x="65" y="45" fill="#fafafa"/>'+
      '<path d="M82 100h156 M82 185h156 M82 150h156" stroke="#607182" stroke-width="3"/>'+
      '<path d="M82 217h156" stroke="#354657" stroke-width="32" stroke-dasharray="3,3,2,1"/>'+
      '<text x="84" y="85" font-family="sans-serif" font-size="22">TEST '+num+'</text></svg>';
    return route.fulfill({contentType:'image/svg+xml',body});
  });
  const shot=async name=>{
    if(process.env.TEST_ARTIFACTS)await page.screenshot({path:process.env.TEST_ARTIFACTS+'/gallery-'+name+'-'+process.env.GC_BROWSER_ENGINE+'.png'});
  };
  const dialog=page.locator('#parcelGallery'),tab=m=>dialog.locator('[data-mode="'+m+'"]');
  const btn=name=>dialog.locator('[data-pg="'+name+'"]');
  const rows=dialog.locator('article'), field=dialog.locator('input'), home=page.locator('[data-view="overview"] [data-parcel-gallery]');
  const ready=async n=>page.waitForFunction(n=>document.querySelectorAll('#parcelGallery article').length===n &&
    !document.querySelector('#parcelGallery[aria-busy]'),n);
  const noLeaks=async()=>{
    assert.ok(await page.evaluate(()=>![location.href,JSON.stringify(history.state),JSON.stringify(localStorage),JSON.stringify(sessionStorage)]
      .some(s=>/signed\.test|JTE3000|GC-PACK-A|REF-241/.test(s))));
  };
  const search=async value=>{await field.fill(value);await field.press('Enter');};
  await page.goto('/#overview');
  await home.waitFor();
  assert.match(await page.locator('#homeLoads .load-head').first().textContent(),/5 کارتۆن.*15 دانە/);
  await shot('home');
  assert.equal(requests.length,0);
  await home.click();
  await ready(24);
  assert.deepEqual(requests,[{mode:'photos',skip:0,find:''}]);
  assert.equal(fixtures.__signed.length,24);
  assert.deepEqual(await dialog.locator('.pg-filters strong').allTextContents(),['27','23','3','1','29']);
  await checkWaybillLayout(page,dialog.locator('.pg-code').first());
  for(const lang of ['en','ar','ckb']){
    await setSiteLanguage(page,lang);
    await dialog.locator('#parcelHeading').filter({hasText:({en:'My photos',ar:'صوري',ckb:'وێنە'})[lang]}).waitFor();
    for(const theme of ['dark','light']){
      await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
      for(const width of [320,390,768,1280]){
        await page.setViewportSize({width,height:844});
        assert.ok(await dialog.evaluate(el=>[el,el.querySelector('.pg-content'),...el.querySelectorAll('article, .pg-filters button,.pg-code, .pg-pages')].
          every(e=>e.scrollWidth<=e.clientWidth+2)),'no horizontal clipping '+lang+' '+width);
        if (width===390||width===320&&theme==='dark'&&lang==='en'||width===1280&&lang==='ckb'&&theme==='light')
          await shot(lang+'-'+width+'-'+theme);
      }
      await page.setViewportSize({width:390,height:844});
      assert.deepEqual(await page.evaluate(unreadableIn,'#parcelGallery'),[],lang+' '+theme);
    }
  }
  assert.equal(requests.length,1,'no repeat fetch on language change');
  await rows.nth(23).locator('[data-photo]').click();
  await dialog.locator('.pg-large img').waitFor();
  await btn('after').click();
  await dialog.locator('.pg-viewer .pg-code').filter({hasText:labels[24].tracking}).waitFor();
  await shot('zoom');
  // A newly added photo should not appear in place of the one being enlarged on refresh.
  await dialog.locator('.pg-bar [data-pg=refresh]').click();
  await dialog.locator('.pg-viewer .pg-code').filter({hasText:labels[24].tracking}).waitFor();
  await btn('before').click();
  await dialog.locator('.pg-viewer .pg-code').filter({hasText:labels[23].tracking}).waitFor();
  await btn('after').click();
  await dialog.locator('.pg-viewer .pg-code').filter({hasText:labels[24].tracking}).waitFor();
  images.unshift(extra(40,{}));
  await dialog.locator('.pg-bar [data-pg=refresh]').click();
  await ready(6);
  assert.equal(await dialog.locator('.pg-viewer').isVisible(),false);
  images.shift();
  await dialog.locator('.pg-bar [data-pg=refresh]').click();
  await ready(5);
  await rows.first().locator('[data-photo]').click();
  await btn('back').click();
  await ready(5);
  assert.equal(requests.at(-1).skip,24);
  assert.equal(await rows.nth(1).locator('.pg-code').textContent(),'Y'.repeat(60));
  assert.equal(await rows.nth(3).locator('.pg-state.is-photo').count(),1);
  assert.equal(await rows.nth(4).locator('.pg-code').count(),0);
  await btn('prev').click();
  await ready(24);
  await tab('pending').click();
  await ready(23);
  assert.equal(await dialog.locator('.pg-state.is-pending').count(),23);
  await shot('labels');
  await tab('scanned').click();
  await ready(3);
  await search('gc-pack-a١۲٢۲۳');
  await ready(1);
  assert.deepEqual(requests.at(-1),{mode:'scanned',find:'GC-PACK-A12223',skip:0});
  assert.equal(await rows.locator('.pg-code').textContent(),labels[2].tracking);
  await btn('clear').click();
  await ready(3);
  await tab('photos').click();
  await ready(24);
  await search(' jte ３００００００００００１ ');
  await ready(2);
  const typed=requests.at(-1).find;
  assert.equal(typed,labels[0].tracking);
  await tab('all').click();
  await ready(1);
  await tab('pending').click();
  await dialog.locator('.pg-empty').waitFor();
  await noLeaks();
  await btn('labels').click();
  await ready(1);
  assert.equal(requests.at(-1).find,typed,'search follows a missing photo into all labels');
  await search('REF-241');
  await btn('pictures').click();
  await ready(1);
  assert.equal(await rows.locator('.pg-state.is-photo').count(),1);
  await btn('clear').click();
  await ready(24);
  const was=requests.length;
  await search('bad%');
  assert.equal(requests.length,was,'reject unsupported searches locally');
  await field.fill('');
  await tab('pending').focus();
  await tab('pending').press('Enter');
  await ready(23);
  assert.ok(await tab('pending').evaluate(el=>el===document.activeElement));
  await btn('close').click();
  assert.ok(await dialog.isHidden());
  assert.equal(await dialog.locator('img').count(),0);

  await page.evaluate(()=>{location.hash='shipments';});
  const list=page.locator('[data-view=shipments] [data-parcel-gallery]');
  for (const broken of ['error','foreign','broken']) {
    fault=broken;
    await list.click();
    await dialog.locator('.pg-message [data-pg=refresh]').waitFor();
    assert.equal(await rows.count(),0);
    assert.equal(await field.inputValue(),'');
    fault='';
    await dialog.locator('.pg-message [data-pg=refresh]').click();
    await ready(24);
    await btn('close').click();
  }
  fixtures.__signError='offline';
  await list.click();
  await ready(24);
  assert.equal(await rows.first().locator('img').count(),0);
  assert.equal(await rows.first().locator('.pg-code').textContent(),labels[0].tracking);
  delete fixtures.__signError;
  await rows.first().locator('button').click();
  await dialog.locator('article img').first().waitFor();
  fault='delayed';
  await tab('scanned').click();
  for(let i=0;i<100&&!release;i++)await page.waitForTimeout(25);
  assert.ok(release);
  await btn('close').click();
  fault='';
  await list.click();
  await ready(24);
  release();
  await hold;
  await page.waitForTimeout(100);
  assert.equal(await rows.count(),24,'delayed result from the previous dialog is ignored');
  assert.equal(await tab('photos').getAttribute('aria-pressed'),'true');
  await page.evaluate(()=>{location.hash='overview';});
  await home.waitFor();
  assert.equal(await dialog.locator('img').count(),0);
  await noLeaks();
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('PASS private account gallery, three languages, small screens, filters, zoom, full-width and Arabic digits, stale reads and retry');
} finally {await browser.close();}
