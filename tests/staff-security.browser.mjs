// Auth endpoints are served only by local fixtures. Never use a real factor.
import assert from 'node:assert/strict'
import {launchStaffBrowser} from './harness/staff-page.mjs'
import {installMocks,seedSession,sessionFor,userFor,staffProfile,PROJECT_URL} from './harness/mock-supabase.mjs'
const baseURL = new URL(process.env.GC_SITE_URL || 'http://127.0.0.1:8798').origin
const browser = await launchStaffBrowser()
const testKey='DEMOSTAFFSETUPKEYEXAMPLE'
try {
  const errors=[], sent=[], deletes=[]
  let user = userFor('staff'), next=0, elevated=false, required=false, staffReads=0, failProvider=false
  const context=await browser.newContext({baseURL,viewport:{width:390,height:844},isMobile:true,
    hasTouch:true,serviceWorkers:'block',timezoneId:'Asia/Baghdad',reducedMotion:'reduce'})
  await context.route('**/*',r=>r.request().method()==='GET'&&new URL(r.request().url()).origin===baseURL?r.continue():r.abort())
  await context.routeWebSocket('**/*',()=>{})
  await seedSession(context,'staff')
  const page=await context.newPage()
  page.setDefaultTimeout(13500)
  page.on('pageerror',e=>errors.push(e.message))
  const seen=await installMocks(page,{role:'staff',overrides:{
    '/auth/v1/user':()=>next>1?{...user,factors:(user.factors||[]).filter(x=>x.status==='verified')}:user,
    'fn:staff-ops-hub/':()=>{staffReads++;return {profile:{settings:{locale:'ckb'}}}}
  }})
  const reply=(r,json,status=200)=>r.fulfill({status,json,headers:{'access-control-allow-origin':'*'}})
  await page.route(PROJECT_URL+'/functions/v1/staff-auth-verify',r=>{
    if(r.request().method()==='OPTIONS')return r.fallback()
    if(required&&!elevated)return reply(r,{authorized:false,code:'mfa_required',error:'MFA required'},403)
    return reply(r,{authorized:true,staff:staffProfile()})
  })
  await page.route(PROJECT_URL+'/auth/v1/factors**',async r=>{
    const req=r.request()
    if(req.method()==='OPTIONS')return r.fallback()
    const location=new URL(req.url()).pathname.split('/').slice(4)
    const factor=user.factors?.find(f=>f.id===location[0])
    if(!location.length) {
      assert.equal(req.method(),'POST')
      if(failProvider)return reply(r,{code:'mfa_totp_enroll_not_enabled',message:'disabled'},422)
      const body=req.postDataJSON()
      assert.equal(body.factor_type,'totp')
      const id='11111111-2222-4333-8444-'+String(++next).padStart(12,'0')
      user={...user,factors:[{id,status:'unverified',factor_type:'totp',friendly_name:body.friendly_name}]}
      return reply(r,{id,type:'totp',totp:{secret:testKey,
        qr_code:'<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192"><rect width="192" height="192" fill="white"/><text x="18" y="98" font-size="26">TEST ONLY</text></svg>'}})
    }
    if(!factor)return reply(r,{error:'missing'},404)
    if(req.method()==='DELETE'){
      deletes.push(factor.status)
      user={...user,factors:[]}
      return reply(r,{id:factor.id})
    }
    if(location[1]==='challenge')return reply(r,{id:'challenge',expires_at:4102444800})
    if(location[1]==='verify'){
      const code=req.postDataJSON().code
      sent.push(code)
      if(code!=='123456')return reply(r,{code:'mfa_verification_failed',message:'wrong'},422)
      factor.status='verified'
      elevated=true
      const session=sessionFor('staff'),parts=session.access_token.split('.')
      const payload=JSON.parse(Buffer.from(parts[1],'base64url'))
      parts[1]=Buffer.from(JSON.stringify({...payload,aal:'aal2'})).toString('base64url')
      return reply(r,{...session,access_token:parts.join('.'),user})
    }
    return r.abort()
  })
  const entry=page.locator('#manageMfa'),dialog=page.locator('#staffSecurity')
  const act=action=>dialog.locator('[data-act="'+action+'"]')
  const phase=async name=>dialog.locator('[data-phase="'+name+'"]').waitFor()
  const code=dialog.locator('input[name=code]')
  const open=async()=>{await entry.click();await phase('start')}
  const start=async()=>{
    await dialog.locator('[name=ready]').check()
    await act('begin').click()
  }
  await page.goto('/staff?tab=settings')
  await open()
  await act('begin').click()
  assert.equal(next,0,'an explicit confirmation is required')
  await start()
  await phase('code')
  await page.waitForFunction(()=>document.querySelector('#staffSecurity img')?.naturalWidth>0)
  await code.fill('۱۲۳')
  for(const [language,width] of [['en',320],['ar',375],['ckb',430]]){
    await page.setViewportSize({width,height:800})
    await page.evaluate(x=>window.GCLocale.set(x),language)
    await page.locator('#staffSecurity[lang="'+language+'"]').waitFor()
    assert.equal(await dialog.getAttribute('dir'),language==='en'?'ltr':'rtl')
    assert.equal(await code.inputValue(),'۱۲۳')
    assert.equal(await dialog.locator('code').count(),0)
    await act('reveal').click()
    assert.equal(await dialog.locator('code').textContent(),testKey)
    assert.deepEqual(await dialog.locator('.gb-body,form,button,label,code,input').evaluateAll(nodes=>nodes
      .filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+3).map(n=>[n.tagName,n.className,n.scrollWidth-n.clientWidth])),[])
    await act('hide').click()
    assert.equal(await dialog.locator('code').count(),0)
    if(process.env.GC_SHOTS)await dialog.screenshot({path:process.env.GC_SHOTS+'/mfa-'+language+'.png'})
  }
  await act('cancel').click()
  await dialog.waitFor({state:'detached'})
  await page.waitForTimeout(350)
  assert.deepEqual(deletes,['unverified'])
  failProvider=true
  await open();await start();await phase('fail')
  failProvider=false;await act('retry').click();await phase('start');await start();await phase('code')
  await code.fill('000000');await act('verify').click()
  await dialog.locator('[role=alert]:not(:empty)').waitFor()
  assert.deepEqual(sent,['000000'])
  assert.equal(await code.inputValue(),'')
  await code.fill('١٢٣٤٥٦');await act('verify').click()
  await phase('active')
  assert.equal(await dialog.locator('img,code,input').count(),0)
  assert.deepEqual(sent,['000000','123456'])
  await act('close').click()
  await entry.click();await phase('active')
  assert.equal(await act('begin').count(),0)
  await act('close').click()
  const privateState=await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage,document.body.textContent]))
  assert.ok(!privateState.includes(testKey))
  assert.ok(seen.every(s=>!s.includes(testKey)))
  required=true;elevated=false
  const readBefore=staffReads
  await page.reload()
  const challenge=page.locator('#mfaCode')
  await challenge.waitFor()
  assert.equal(await page.locator('.gc-shell').count(),0)
  assert.equal(staffReads,readBefore)
  await page.locator('#changeAccount').click()
  await page.locator('#loginEmail').waitFor()
  await page.fill('#loginEmail','staff@example.org');await page.fill('#loginPassword','synthetic-login-test')
  await page.click('#loginBtn')
  await challenge.waitFor()
  assert.equal(staffReads,readBefore)
  await challenge.fill('000000')
  await page.click('#loginBtn')
  await page.locator('#loginBtn:enabled').waitFor()
  assert.equal(await page.locator('.gc-shell').count(),0)
  assert.equal(await challenge.inputValue(),'')
  await challenge.fill('۱۲۳۴۵۶')
  await page.click('#loginBtn')
  await entry.waitFor()
  assert.deepEqual(sent,['000000','123456','000000','123456'])
  assert.deepEqual(deletes,['unverified'])
  assert.deepEqual(errors,[])
  await context.close()
  console.log('✓ Opt-in, secret cleanup, failed setup, code correction, stale session, login challenge, switching account and three languages')
} finally {await browser.close()}
