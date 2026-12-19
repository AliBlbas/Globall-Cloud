// All session reads and sign-outs are synthetic and blocked from the network.
import {launchStaffBrowser,staffPage} from './harness/staff-page.mjs'
import {PROJECT_URL,staffProfile} from './harness/mock-supabase.mjs'
import assert from 'node:assert/strict'
const browser=await launchStaffBrowser()
const now=new Date().toISOString(),before=new Date(Date.now()-3600000).toISOString()
const own={current_session:true,device:'iphone',browser:'safari',signed_in:now,refreshed:now}
const other={current_session:false,device:'android',browser:'chrome',signed_in:before,refreshed:before}
const replies=[own,other,{...other,device:'<img onerror=alert(1)>',browser:'PRIVATE_VALUE'}]
let rows=replies,mode='normal',out=0,reads=0,subject='admin'
const overrides={
 'fn:staff-auth-verify':()=>({authorized:true,staff:{...staffProfile(),role:subject}}),
 'fn:staff-ops-hub/':{profile:{settings:{locale:'ckb'}}},
 'rest:rpc/gc_my_staff_sessions':(u,req)=>{
   reads++
   if(mode==='invalid')return {total:2,sessions:[other,other]}
   return {total:rows.length,checked_at:now,sessions:rows}
 }
}
try{
 const {page:p,context,errors}=await staffPage(browser,{tab:'settings',width:375,overrides})
 p.setDefaultTimeout(13000)
 await p.route(PROJECT_URL+'/auth/v1/logout**',async r=>{
   if(r.request().method()==='OPTIONS')return r.fallback()
   assert.equal(r.request().method(),'POST')
   assert.equal(new URL(r.request().url()).searchParams.get('scope'),'others')
   out++
   if(mode==='normal')rows=[own]
   return r.fulfill({status:204,headers:{'access-control-allow-origin':'*'}})
 })
 const launch=p.locator('[data-tool=devices]'),panel=p.locator('[data-work=devices]')
 await launch.waitFor();assert.equal(reads,0)
 assert.ok(await p.locator('#manageMfa').isVisible())
 await launch.click()
 const confirm=panel.locator('[data-confirm-others]'),submit=panel.locator('[data-end-others] button[type=submit]')
 await confirm.waitFor()
 assert.equal(await panel.locator('img').count(),0)
 assert.doesNotMatch(await panel.innerText(),/PRIVATE_VALUE|onerror/)
 for(const [lang,width,txt] of [['ckb',320,'ئامێرەکانم'],['ar',375,'أجهزتي'],['en',1170,'My devices']]){
   await p.setViewportSize({width,height:820})
   await p.evaluate(x=>window.GCLocale.set(x),lang)
   await panel.locator('h2').filter({hasText:txt}).waitFor()
   assert.equal(await panel.getAttribute('dir'),lang==='en'?'ltr':'rtl')
   assert.deepEqual(await panel.locator('.gb-body,.gb-cell,.gb-tools,button').evaluateAll(items=>items.filter(x=>x.scrollWidth>x.clientWidth+2).map(x=>x.className)),[])
   if(process.env.GC_PROOF)await panel.screenshot({path:process.env.GC_PROOF+'-devices-'+lang+'.png'})
 }
 await confirm.click()
 await panel.locator('[data-stop]').click()
 assert.equal(out,0)
 await confirm.click()
 rows=[own,other]
 await submit.click()
 await panel.getByText(/Could not confirm/).waitFor()
 assert.equal(out,0,'changed session list requires refresh')
 await panel.locator('[data-work-refresh]').click()
 await confirm.click()
 rows=[own,{...other,signed_in:new Date(Date.now()-7200000).toISOString()}]
 await submit.click()
 await panel.getByText(/Could not confirm/).waitFor()
 assert.equal(out,0,'replacing a session with another also requires refresh')
 await panel.locator('[data-work-refresh]').click()
 await confirm.click()
 mode='unsure'
 await submit.click()
 await panel.getByText(/Could not confirm/).waitFor()
 assert.equal(out,1,'a successful HTTP response alone is not enough')
 mode='normal'
 await submit.click()
 await panel.getByText(/Other sessions ended/).waitFor()
 assert.equal(out,2)
 assert.equal(await confirm.count(),0)
 assert.ok(await p.locator('#logoutBtn').count())
 mode='invalid'
 await panel.locator('[data-work-refresh]').click()
 await panel.getByText(/Unable to verify/).waitFor()
 assert.equal(await confirm.count(),0)
 await panel.locator('[data-gb-close]').click()
 mode='normal';rows=replies
 await launch.click();await confirm.click()
 await p.evaluate(()=>window.dispatchEvent(new Event('pagehide')))
 await panel.waitFor({state:'detached'})
 assert.equal(out,2)
 await launch.click();await confirm.click()
 await p.evaluate(()=>{window.gcStaffIdentity=null;window.dispatchEvent(new CustomEvent('gc:staff-verified'))})
 await panel.waitFor({state:'detached'})
 assert.equal(out,2)
 assert.deepEqual(errors,[])
 await context.close()
 console.log('PASS private sessions, device labels, three languages, confirmation, revalidation, scoped sign-out, sign-out verification, page exit, account switch')
}finally{await browser.close()}
