import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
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
      if(body?.action==='china_customer_register'){calls.push(body);return {ok:true,gc_code:body.data.gc_code,is_active:false};}
      if(body?.action==='group_link_preview'){
        calls.push(body);
        const lines=body.data.titles.split('\n');
        return {ok:true,rows:lines.map((title,i)=>({line:i+1,gc_code:title.match(/^GCN?-[0-9]+/)[0],status:title.startsWith('GCN-')?'china_unmapped':i===1?'missing':'matched',active:i===0?false:null,has_account:i===0?false:null})),summary:{matched:lines.length-1,missing:1}};
      }
      if(body?.action==='group_link_import_preview'){
        calls.push(body);
        return {ok:true,review_id:'fixture-preview',rows:body.data.rows.map((r,i)=>({line:i+1,gc_code:r.gc_code,status:r.gc_code.startsWith('GCN-')?'china_unmapped':!r.invite_url?'missing_link':i===0?'ready':'duplicate_link',active:false})),summary:{}};
      }
      if(body?.action==='group_link_import_apply'){calls.push(body);return {ok:true,saved:body.data.selection.length};}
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
  await sp.locator('#gcModal [data-close]').first().click();
  await sp.locator('#registerChinaCustomer').click();
  const cf=sp.locator('[data-china-register]');await cf.waitFor();
  await cf.locator('[name=gc_code]').fill('GCN-1150');
  await cf.locator('[name=name]').fill('Fictional China customer');
  await cf.locator('[name=confirm_code]').fill('GC-1150');
  await cf.locator('[name=verified]').selectOption('yes');
  await cf.locator('button[type=submit]').click();
  assert.equal(calls.filter(x=>x.action==='china_customer_register').length,0);
  await cf.locator('[name=confirm_code]').fill('GCN-1150');
  await cf.locator('button[type=submit]').click();
  await cf.waitFor({state:'hidden'});
  assert.deepEqual(calls.find(x=>x.action==='china_customer_register').data,{gc_code:'GCN-1150',confirm_code:'GCN-1150',name:'Fictional China customer',identity_verified:true,is_active:false});
  await sp.locator('#gcModal [data-close]').first().click();
  await sp.locator('#reviewWhatsappGroups').click();
  const rf=sp.locator('[data-wa-roster]');await rf.waitFor();
  await rf.locator('[name=titles]').fill('GC-800001 Nj\nGC-800002\nGCN-800001 China');
  await rf.locator('button[type=submit]').click();
  await sp.locator('[data-roster-result]').waitFor();
  assert.equal(await sp.locator('[data-roster-rows] tr').count(),3);
  await sp.locator('[data-roster-filter]').selectOption('china_unmapped');
  assert.equal(await sp.locator('[data-roster-rows] tr').count(),1);
  assert.match(await sp.locator('[data-roster-rows]').innerText(),/GCN-800001/);
  await sp.locator('[data-roster-filter]').selectOption('missing');
  assert.equal(await sp.locator('[data-roster-rows] tr').count(),1);
  assert.equal(await calls.filter(x=>x.action==='group_link_preview').length,1);
  const download=sp.waitForEvent('download');
  await sp.locator('[data-roster-export]').click();
  const file=await download;assert.equal(file.suggestedFilename(),'globall-whatsapp-group-review.csv');
  const csv=await fs.readFile(await file.path(),'utf8');
  assert.match(csv,/1,GC-800001,matched,false,false,\r?\n2,GC-800002,missing,,,/);
  assert.match(csv,/3,GCN-800001,china_unmapped,,,/);
  assert.doesNotMatch(csv,/Nj|https:\/\/|fixture-wa|Test customer/);
  await rf.locator('[name=titles]').fill('GC-800005');
  assert.equal(await sp.locator('[data-roster-result]').isVisible(),false);
  assert.deepEqual(staff.errors,[]);
  await sp.locator('#gcModal [data-close]').first().click();
  await sp.locator('#reviewWhatsappInvites').click();
  const importForm=sp.locator('[data-invite-review]');await importForm.waitFor();
  for(const sep of [',','\t',';']){
    const pairs=[['source_line','gc_code','whatsapp_invite_link'],['81','GC-0800001',invite],['29','GCN-0800001','']].map(v=>v.join(sep)).join('\n');
    await importForm.locator('[name=pairs]').fill(pairs);
    await importForm.locator('button[type=submit]').click();
    await sp.locator('[data-invite-result]').waitFor();
    assert.deepEqual(calls.at(-1).data.rows,[{gc_code:'GC-0800001',invite_url:invite},{gc_code:'GCN-0800001',invite_url:''}]);
    assert.equal(await sp.locator('[data-invite-rows] [data-pick]').count(),1);
  }
  await importForm.locator('[name=pairs]').fill('gc_code,whatsapp_invite_link,ignored\nGC-800001,'+invite+',not exported\nGCN-800001,'+other+',not exported');
  await importForm.locator('button[type=submit]').click();
  await sp.locator('[data-invite-result]').waitFor();
  assert.equal(await sp.locator('[data-invite-rows] [data-pick]').count(),1);
  assert.equal(await sp.locator('[data-invite-apply]').isDisabled(),true);
  assert.equal(JSON.stringify(calls.at(-1)).includes('not exported'),false);
  await sp.locator('[data-invite-rows] [data-pick]').click();
  assert.equal(await sp.locator('[data-invite-rows] [data-pick]').getAttribute('aria-pressed'),'true');
  const decline=sp.waitForEvent('dialog').then(d=>d.dismiss());
  await Promise.all([decline,sp.locator('[data-invite-apply]').click()]);
  assert.equal(calls.filter(x=>x.action==='group_link_import_apply').length,0);
  const accept=sp.waitForEvent('dialog').then(d=>d.accept());
  await Promise.all([accept,sp.locator('[data-invite-apply]').click()]);
  await sp.locator('[data-invite-result]').waitFor({state:'hidden'});
  assert.deepEqual(calls.at(-1).data.selection,[1]);
  assert.equal(calls.at(-1).data.confirmed,true);
  assert.deepEqual(staff.errors,[]);
  await staff.context.close();


  console.log('Staff mobile group link: exact GC confirmation, inactive status untouched, no group opened or message sent.');

}finally{await browser.close();}
