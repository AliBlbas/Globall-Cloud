import assert from 'node:assert/strict';
import {launchStaffBrowser, staffPage, onlySiteGet} from './harness/staff-page.mjs';
import {customerPayload, installMocks, seedSession} from './harness/mock-supabase.mjs';
const browser=await launchStaffBrowser(),baseURL=new URL(process.env.GC_SITE_URL||'http://127.0.0.1:8798').origin;
const invite='https://chat.whatsapp.com/FictionalTestGroupA1234';
const other='https://chat.whatsapp.com/FictionalTestGroupB1234';
try{
  const ctx=await browser.newContext({baseURL,viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  await ctx.route('**/*',onlySiteGet(baseURL));
  await ctx.routeWebSocket('**/*',()=>{});
  await seedSession(ctx,'customer');
  const page=await ctx.newPage(), errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const profile=customerPayload();
  let response={ok:true,gc_code:'GC-1005',invite_url:invite}, checks=0;
  await installMocks(page,{role:'customer',overrides:{'fn:customer-self':(url,req)=>{
    if(req.method()==='POST'&&req.postDataJSON()?.action==='whatsapp_group_link'){checks++;return response;}
    return profile;
  }}});
  await page.goto('/#settings');
  const button=page.locator('#checkWhatsappGroup'),link=page.locator('#openWhatsappGroup');
  await button.waitFor();assert.equal(await link.getAttribute('href'),null);
  await button.click();await link.waitFor();assert.equal(await link.getAttribute('href'),invite);
  assert.equal(await link.getAttribute('rel'),'noopener noreferrer');
  response={ok:true,gc_code:'GC-9999',invite_url:other};
  await button.click();await page.waitForFunction(()=>!document.getElementById('checkWhatsappGroup').disabled);
  assert.equal(await link.getAttribute('href'),null);assert.equal(await link.isVisible(),false);
  response={ok:true,gc_code:'GC-1005',invite_url:'https://chat.whatsapp.com.evil.test/FictionalTestGroupA1234'};
  await button.click();await page.waitForFunction(()=>!document.getElementById('checkWhatsappGroup').disabled);
  assert.equal(await link.getAttribute('href'),null);
  assert.equal(checks,3);assert.deepEqual(errors,[]);
  const width=await page.evaluate(()=>document.documentElement.scrollWidth);
  assert.ok(width<=392,'mobile width '+width);
  await ctx.close();
  console.log('Customer mobile group link: own link, foreign code/unsafe link suppressed; no outbound requests.');
  const c={id:'c1000000-0000-4000-8000-000000000025',gc_code:'GC-1150',code:'GC-1150',name:'Test customer',is_active:false};
  const calls=[];
  const staff=await staffPage(browser,{tab:'customers',width:390,overrides:{
    'fn:operations-v4/':(url)=>({ok:true,items:url.searchParams.get('kind')==='customers'?[c]:[],rows:[]}),
    'fn:account-admin/':(url,req)=>{
      const body=req.method()==='POST'?req.postDataJSON():null;
      if(body?.action?.startsWith('group_link_')){
        calls.push(body);return {ok:true,gc_code:'GC-1150',invite_url:body.action==='group_link_get'?null:invite};
      }
      return {ok:true,items:[],rows:[]};
    }
  }});
  const sp=staff.page,btn=sp.locator('[data-customer-group]');
  await btn.waitFor();await btn.click();
  const form=sp.locator('[data-group-form]');await form.waitFor();
  await form.locator('[name=invite]').fill(invite);
  await form.locator('[name=confirm]').fill('GC-1151');
  await form.locator('button[type=submit]').click();
  assert.equal(calls.filter(x=>x.action==='group_link_set').length,0);
  await form.locator('[name=confirm]').fill('GC-1150');
  await form.locator('button[type=submit]').click();
  await form.locator('[data-group-open]').waitFor();
  assert.equal(await form.locator('[data-group-open]').getAttribute('href'),invite);
  assert.equal(calls.at(-1).data.id,c.id);assert.equal(calls.at(-1).data.gc_code,'GC-1150');
  assert.equal('is_active' in calls.at(-1).data,false);
  assert.deepEqual(staff.errors,[]);
  await staff.context.close();
  console.log('Staff mobile group link: exact GC confirmation, inactive status untouched, no group opened or message sent.');

}finally{await browser.close();}
