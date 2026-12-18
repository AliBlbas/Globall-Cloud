// Use the production SDK with synthetic sessions and intercepted Storage calls.
// The only network traffic that may reach a server is same-origin static GETs.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {launchStaffBrowser,staffPage} from './harness/staff-page.mjs';
import {PROJECT_URL,customerPayload,installMocks,seedSession,userFor} from './harness/mock-supabase.mjs';

const baseURL=new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8788').origin;
const browser=await launchStaffBrowser();
const owner=userFor('staff').id;
const oldKey=owner+'/profile-111.png';
const other='21111111-2222-4333-8444-555555555555/profile-111.png';
const png=readFileSync('logo-icon-192.png');
const headers={'access-control-allow-origin':'*'};
const reads=[], writes=[], invalid=[];
let deny=false;
async function storage(page) {
  await page.route(PROJECT_URL+'/storage/**', async route=>{
    const r=route.request(), url=new URL(r.url());
    if (r.method()==='OPTIONS')return route.fallback();
    const valid=/^Bearer [A-Za-z0-9._-]+$/.test(r.headers().authorization||'');
    const obj=url.pathname.match(/^\/storage\/v1\/object\/(?:authenticated\/)?avatars\/(.+)$/);
    if (!valid || !obj || !obj[1].startsWith(owner+'/') || url.searchParams.has('token')) {
      invalid.push('unexpected avatar call '+r.method());
      return route.abort();
    }
    if (r.method()==='GET') {
      reads.push(obj[1]);
      if (deny) return route.fulfill({status:403,headers,json:{message:'Forbidden'}});
      return route.fulfill({status:200,headers,contentType:'image/png',body:png});
    }
    if (r.method()==='POST' && r.headers()['x-upsert']!=='true' && r.postDataBuffer()?.equals(png) && r.headers()['content-type']==='image/png'){
      writes.push(obj[1]);
      return route.fulfill({headers,json:{Key:'avatars/'+obj[1]}});
    }
    invalid.push(r.method());
    return route.abort();
  });
}
const loaded=async (p,selector)=>p.waitForFunction(sel=>{
  const img=document.querySelector(sel);
  return img?.naturalWidth===192 && img.complete && img.src.startsWith('blob:');
},selector,{timeout:14000});
try {
  const edits=[];
  const {page,context,errors}=await staffPage(browser,{
    tab:'settings',width:375,beforeNavigate:storage,overrides:{
      'rest:staff_profiles':(url,req)=>{
        if(req.method()==='PATCH'){
          edits.push({staff:url.searchParams.get('staff_id'),fields:req.postDataJSON()});
          return [{avatar_key:req.postDataJSON().avatar_key}];
        }
        return [{staff_id:owner,avatar_key:oldKey,locale:'ckb'}];
      },
    },
  });
  await loaded(page,'#gcAvatarPreview img');
  assert.deepEqual(reads,[oldKey]);
  const input=page.locator('#gcAvatarFile');
  await input.setInputFiles({name:'disguised.png',mimeType:'image/png',buffer:Buffer.from('PK Not a photo')});
  await page.waitForSelector('#gcToast:not(:empty)');
  await page.waitForSelector('#gcAvatarPanel button:enabled');
  assert.equal(edits.length,0);assert.equal(writes.length,0);
  await input.setInputFiles({name:'private-name.png',mimeType:'image/png',buffer:png});
  await page.waitForSelector('#gcAvatarPanel button:enabled');
  await loaded(page,'#gcAvatarPreview img');
  assert.equal(writes.length,1);assert.equal(edits.length,1);
  assert.match(writes[0],new RegExp('^'+owner+'/profile-[a-f0-9-]{36}\\.png$'));
  assert.equal(edits[0].staff,'eq.'+owner);
  assert.equal(edits[0].fields.avatar_key,writes[0]);
  assert.deepEqual(Object.keys(edits[0].fields).sort(),['avatar_key','updated_at']);
  assert.deepEqual(invalid,[]);assert.deepEqual(errors,[]);
  await context.close();
  console.log('✓ Staff preview is private. A disguised file is rejected. A replacement updates the owner only and keeps the previous file.');

  const ctx=await browser.newContext({baseURL,viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  await ctx.route('**/*',route=>route.request().method()==='GET'&&new URL(route.request().url()).origin===baseURL?route.continue():route.abort());
  await ctx.routeWebSocket('**/*',()=>{});
  await seedSession(ctx,'customer');
  const portal=await ctx.newPage();
  portal.on('pageerror',e=>errors.push(e.message));
  let key=oldKey;
  const original=PROJECT_URL+'/storage/v1/object/public/avatars/';
  await installMocks(portal,{role:'customer',overrides:{'fn:customer-self':()=>{
    const profile=customerPayload();
    profile.profile.avatar_url=original+key;
    return profile;
  }}});
  await storage(portal);
  await portal.goto('/#overview');
  await loaded(portal,'#sideAvatar img');
  assert.deepEqual(reads,[oldKey,oldKey]);
  for (const k of [other,owner+'/%2e%2e/other.png',owner+'/book.xlsx',oldKey]) {
    key=k;deny=k===oldKey;
    await portal.reload();
    await portal.waitForFunction(()=>document.querySelector('#sideCode')?.textContent?.includes('GC-1005'));
    await portal.waitForLoadState('networkidle');
    assert.equal(await portal.locator('#sideAvatar img').count(),0);
    assert.ok((await portal.locator('#sideAvatar').textContent()).trim());
  }
  assert.deepEqual(reads,[oldKey,oldKey,oldKey]);
  assert.deepEqual(invalid,[]);assert.deepEqual(errors,[]);
  await ctx.close();
  console.log('✓ Customer initials when access is denied. No public download, foreign key, non-image or traversal request.');
}finally{await browser.close()}
