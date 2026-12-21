// Run the deployed UI with every Auth, roster, RPC and storage call served
// by synthetic local fixtures. No credentials or live writes are needed.
import assert from 'node:assert/strict'
import {launchStaffBrowser,setSiteLanguage,staffPage} from './harness/staff-page.mjs'
import {PROJECT_URL,staffProfile,userFor,sessionFor} from './harness/mock-supabase.mjs'
const browser=await launchStaffBrowser()
const shots=process.env.GC_SCAN_SHOTS
const other='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const when='2026-12-18T19:36:06.349237+00:00'
const super2={id:other,name:'باران محەمەد',role:'super_admin',branch:'all',active:true,updated_at:when}
const admin={id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',name:'زانا عومەر',role:'admin',branch:'all',active:true,eligible:true,updated_at:when}
const worker={id:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',full_name:'Warehouse Worker',role:'warehouse',branch:'china',is_active:true,updated_at:when}
const factorId='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
const operator={...userFor('staff'),factors:[{id:factorId,status:'verified',factor_type:'totp',friendly_name:'Test authenticator'}]}
const reason='Approved fixture reason'
const events=[{event:'suspend',actor:'ئارام کەریم',at:when,subject:super2.name,reason},
  {event:'accepted',actor:'ئارام کەریم',at:when,subject:'ئارام کەریم',reason:'Verified.'},
  {event:'appointed',actor:null,at:when,subject:'ئارام کەریم',reason:'<img src=x onerror=alert(1)>'}]
const response=(r,json,status=200)=>r.fulfill({status,json,headers:{'access-control-allow-origin':'*'}})
async function open({role='super_admin',stage='standard',width=375}={}) {
  const calls=[],codes=[],staffWrites=[]
  const policy={stage,result:'success',remaining:720,hold:null,verify:false}
  const items=[staffProfile(),{...super2,full_name:super2.name,is_active:true},worker]
  const {page,context,errors,seen}=await staffPage(browser,{tab:'settings',width,
    overrides:{
      '/auth/v1/user':()=>operator,
      'fn:staff-auth-verify':{authorized:true,staff:{...staffProfile(),role}},
      'fn:staff-ops-hub/':{profile:{settings:{locale:'ckb'}}},
      'fn:account-admin/':(url,request)=>{
        if(request.method()==='POST'){
          const body=request.postDataJSON()
          staffWrites.push(body)
          return {ok:true}
        }
        return {items}
      },
    },
    beforeNavigate:async p=>{
      p.setDefaultTimeout(11000)
      await p.route(PROJECT_URL+'/rest/v1/rpc/gc_owner_day_v1**',async r=>{
        if(r.request().method()==='OPTIONS')return r.fallback()
        assert.equal(policy.stage,'active')
        assert.deepEqual(r.request().postDataJSON(),{})
        const totals={labels:7,loaded:1,sent:1,received:1,delivered:2,reviews:0,actions:12}
        return response(r,{state:'active',checked_at:when,totals,alerts:{missing:6,extra:1},reminders:3,unassigned:2,
          operations:{routes:[{origin:'dubai',received:7,sent:7,arrived:7,delivered:0,flags:1},
            {origin:'china',received:3,sent:3,arrived:3,delivered:3,flags:0}],
            erbil:{received:10,delivered:3,dispatch:{sent:2,returned:0,moving:1},queue:{review:4,unsent:2,held:3,newer:1}}},
          origin:[{origin:'dubai',incoming:7}],cash:[{branch:'hawler',currency:'IQD',receipts:5100,out:100,expected:5000,counted:4900,difference:-100}],
          staff:[{...totals,name:'Staff <img src=x>',latest:when}]})
      })
      await p.route(PROJECT_URL+'/rest/v1/rpc/gc_owner_control**',async r=>{
        const req=r.request()
        if(req.method()==='OPTIONS')return r.fallback()
        assert.equal(req.method(),'POST')
        const body=req.postDataJSON()
        calls.push(body)
        assert.ok(!('p_actor' in body))
        const command=body.p_command
        if (command==='status') return response(r,{state:policy.stage})
        if (command==='accept') {policy.stage='active';return response(r,{state:'active'})}
        if (command==='overview') {
          if (policy.hold) await policy.hold
          return response(r,{state:'active',team:[super2,admin,{...admin,id:worker.id,branch:'erbil',name:'Sara <script>',eligible:false}],history:events,remaining_seconds:policy.remaining})
        }
        if (policy.result==='changed') return response(r,{message:'gc_access_changed',code:'P0001'},400)
        if (policy.result==='expired') return response(r,{message:'gc_verify_again',code:'42501'},403)
        if (policy.result==='lost') return r.abort('failed')
        return response(r,{state:'active',event:command,review_id:9})
      })
      await p.route(PROJECT_URL+'/auth/v1/factors**',async r=>{
        const req=r.request()
        if(req.method()==='OPTIONS')return r.fallback()
        if (req.url().endsWith('/challenge')) return response(r,{id:'fixture-challenge',expires_at:4102444800})
        if (req.url().endsWith('/verify')) {
          const code=req.postDataJSON().code
          codes.push(code)
          if (code!=='123456') return response(r,{code:'mfa_verification_failed',message:'wrong'},422)
          if (policy.verify) policy.stage='accept'
          return response(r,{...sessionFor('staff'),user:operator})
        }
        return r.abort()
      })
    },
  })
  const box=page.locator('#gcAccessDialog')
  const act=id=>page.locator(`[data-ga="${id}"]`)
  const view=key=>page.locator(`#gcAccessDialog[data-view="${key}"]`).waitFor()
  const shot=async name=>{
    await page.evaluate(()=>document.fonts.ready)
    if (shots) await page.screenshot({path:`${shots}/${name}.png`})
    const widths=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('#gcStaffControls,#gcAccessDialog,#gcAccessDialog .ga-body,#gcAccessDialog .ga-row')].filter(el=>el.clientWidth>0).map(el=>[el.scrollWidth,el.clientWidth]))
    assert.ok(widths.every(([a,b])=>a<=b+1),name+' horizontal clipping '+JSON.stringify(widths))
  }
  const finish=async()=>{
    assert.deepEqual(errors,[])
    assert.ok(!seen.some(x=>x.includes(reason)))
    assert.ok(!await page.evaluate(r=>[localStorage,sessionStorage].some(s=>JSON.stringify(s).includes(r)),reason))
    await context.close()
  }
  await page.locator('#manageMfa').waitFor()
  if (role==='super_admin') await page.locator('#openStaffManager').waitFor()
  return {page,context,box,act,view,calls,codes,policy,staffWrites,shot,finish}
}
const hide=page=>page.evaluate(()=>{
  Object.defineProperty(document,'hidden',{configurable:true,value:true})
  document.dispatchEvent(new Event('visibilitychange'))
  delete document.hidden
  document.dispatchEvent(new Event('visibilitychange'))
})
try {
  {
    const {page,calls,finish}=await open({role:'admin'})
    assert.equal(await page.locator('#openStaffManager').count(),0)
    assert.equal(calls.length,0)
    await finish()
  }
  {
    const {page,box,act,view,calls,staffWrites,shot,finish}=await open()
    await page.locator('#openStaffManager').click()
    await view('directory')
    await shot('directory')
    assert.equal(await box.locator('#staffRows button').count(),1)
    await box.locator('#staffQ').fill('Worker')
    await act('edit-2').click()
    await view('staff-form')
    assert.equal(await box.locator('[name=password],[name=email],[value=super_admin]').count(),0)
    await box.locator('[name=role]').selectOption('operations')
    await box.locator('button[type=submit]').click()
    await view('directory')
    assert.equal(staffWrites.length,1)
    assert.equal(staffWrites[0].data.expected_updated_at,when)
    assert.equal(staffWrites[0].data.id,worker.id)
    assert.equal(staffWrites[0].data.role,'operations')
    await box.locator('#newStaffBtn').click()
    await view('staff-form')
    assert.equal(await box.locator('[value=super_admin]').count(),0)
    await box.locator('[name=full_name]').fill('New Fixture')
    await box.locator('[name=email]').fill('test@example.test')
    await box.locator('[name=password]').fill('fixture-never-returned')
    await box.locator('[name=send_invite]').selectOption('invite')
    assert.equal(await box.locator('[name=password]').inputValue(),'')
    await box.locator('button[type=submit]').click()
    await view('directory')
    assert.equal(staffWrites.length,2)
    assert.equal(staffWrites[1].data.send_invite,true)
    assert.ok(!('password' in staffWrites[1].data))
    await hide(page)
    assert.equal(await box.count(),0)
    assert.equal(await page.locator('#gcOwnerAccess').count(),0)
    assert.deepEqual(calls.map(x=>x.p_command),['status'])
    await finish()
    console.log('PASS ordinary staff and peer Super Admin, search, edit, invitation, privacy')
  }
  {
    const {page,box,act,view,calls,codes,policy,shot,finish}=await open({stage:'verify'})
    await act('open-review').click()
    await view('verify')
    const code=box.locator('input[name=code]')
    await code.fill('۱۲۳')
    await hide(page)
    await view('verify')
    assert.equal(await code.inputValue(),'','do not show an earlier code after switching apps')
    await shot('verification')
    await code.fill('000000')
    await box.locator('button[type=submit]').click()
    await box.locator('[role=alert]').waitFor()
    assert.equal(await code.inputValue(),'')
    policy.verify=true
    await code.fill('١٢٣٤٥٦')
    await box.locator('button[type=submit]').click()
    await view('accept')
    assert.deepEqual(codes,['000000','123456'])
    assert.ok(!calls.some(x=>x.p_command==='accept'||x.p_command==='overview'))
    await shot('accept')
    await act('accept').click()
    await view('review')
    assert.equal(calls.filter(x=>x.p_command==='accept').length,1)
    assert.equal(await box.locator('script,img').count(),0)
    await act('close').click()
    await finish()
    console.log('PASS wrong and correct second factors, deliberate acceptance')
  }
  for (const [lang,width] of [['ckb',375],['ar',320],['en',1280]]) {
    const {page,box,act,view,calls,policy,shot,finish}=await open({stage:'active',width})
    await act('open-review').waitFor()
    await setSiteLanguage(page,lang)
    if (lang==='en') await page.evaluate(()=>document.documentElement.setAttribute('data-gc-theme','light'))
    await page.locator('#gcOwnerAccess').scrollIntoViewIfNeeded()
    await shot('settings-'+lang)
    await act('open-review').click()
    await view('review')
    assert.equal(await box.getAttribute('dir'),lang==='en'?'ltr':'rtl')
    assert.equal(await box.locator('[data-ga^=promote-]').count(),1)
    assert.ok((await box.innerText()).includes('Sara <script>'))
    assert.ok((await box.innerText()).includes('#aaaaaaaa'))
    await shot('review-'+lang)
    await act('today').click()
    await view('daily')
    assert.equal(await box.locator('.ga-day-totals dd').first().innerText(),'7')
    assert.equal(await box.locator('.ga-day-totals dd').nth(1).innerText(),'1')
    assert.ok((await box.innerText()).includes('5,100'))
    assert.equal(await box.locator('img').count(),0)
    assert.deepEqual(await box.locator('.ga-routes .ga-row dd').allInnerTexts(),['7','7','7','0','3','3','3','3'])
    assert.deepEqual(await box.locator('.ga-legs dd').allInnerTexts(),['2','0','1'])
    const routes=box.locator('.ga-routes')
    assert.match(await routes.innerText(),({ckb:/هەولێر/,ar:/أربيل/,en:/Erbil/})[lang])
    assert.equal(await routes.evaluate(el=>el.scrollWidth<=el.clientWidth+2),true)
    await shot('daily-'+lang)
    await routes.locator('h3').last().evaluate(el=>el.scrollIntoView({block:'center'}))
    await shot('operations-'+lang)
    await box.locator('.ga-stats summary').click()
    await act('refresh').click()
    await view('daily')
    await act('team').click()
    await view('review')
    await act('history').click()
    assert.equal(await box.locator('script,img').count(),0)
    assert.ok((await box.innerText()).includes(reason))
    await shot('history-'+lang)
    await act('team').click()
    await act('suspend-0').click()
    await view('confirm')
    await shot('confirm-'+lang)
    await box.locator('[name=reason]').fill('      ')
    await box.locator('button[type=submit]').click()
    await box.locator('[role=alert]').waitFor()
    assert.equal(calls.filter(x=>x.p_command==='suspend').length,0)
    await box.locator('[name=reason]').fill(reason)
    await box.locator('button[type=submit]').evaluate(el=>{el.click();el.click()})
    await view('review')
    assert.deepEqual(calls.filter(x=>x.p_command==='suspend'),[{p_command:'suspend',p_target:other,p_expected:when,p_reason:reason}])
    await act('promote-1').click()
    await act('cancel').click()
    assert.ok(!calls.some(x=>x.p_command==='promote'))
    if (lang==='ckb') {
      for (const outcome of ['expired','changed','lost']) {
        policy.result=outcome
        await act('demote-0').click()
        await box.locator('[name=reason]').fill(reason)
        await box.locator('button[type=submit]').click()
        await view('problem')
        assert.ok(!(await box.innerText()).includes(reason))
        await act('refresh').click()
        await view('review')
      }
      assert.equal(calls.filter(x=>x.p_command==='demote').length,3)
      await act('history').click()
      await hide(page)
      assert.equal(await box.count(),0)
      policy.remaining=1
      await act('open-review').click()
      await view('review')
      await view('problem')
      assert.ok(!(await box.innerText()).includes(super2.name))
    }
    await act('close').click()
    await finish()
    console.log('PASS '+lang+' at '+width+'px, private history and confirmed changes')
  }
  {
    const {page,box,act,calls,policy,view,finish}=await open({stage:'active'})
    await act('open-review').click()
    await view('review')
    await act('history').click()
    assert.ok((await box.innerText()).includes(reason))
    const transition=(type)=>page.evaluate(type=>{
      window.dispatchEvent(new PageTransitionEvent(type,{persisted:true}))
    },type)
    await transition('pagehide')
    assert.equal(await box.count(),0)
    assert.equal(await page.locator('#gcOwnerAccess').count(),0)
    assert.ok(!(await page.locator('body').innerText()).includes(reason))
    policy.stage='standard'
    await transition('pageshow')
    await page.locator('#openStaffManager').waitFor({timeout:4000})
    assert.equal(await page.locator('#gcOwnerAccess').count(),0,'refresh the server decision on a cached page')
    assert.deepEqual(calls.map(x=>x.p_command),['status','status','overview','status'])
    await page.locator('#openStaffManager').click()
    await view('directory')
    await page.evaluate(()=>document.querySelector('#view').remove())
    await box.waitFor({state:'detached',timeout:2000})
    await finish()
    console.log('PASS history cleanup, server recheck on return and detached Settings')
  }
  {
    const {page,act,calls,finish}=await open({stage:'recovery'})
    await page.locator('#gcOwnerAccess').waitFor()
    assert.equal(await act('open-review').count(),0)
    assert.deepEqual(calls.map(x=>x.p_command),['status'])
    await finish()
  }
  {
    const {page,box,act,view,policy,finish}=await open({stage:'active'})
    let release
    policy.hold=new Promise(resolve=>{release=resolve})
    const requested=page.waitForRequest(r=>r.url().includes('gc_owner_control') && r.postData()?.includes('overview'))
    await act('open-review').click()
    await view('loading')
    await requested
    await act('close').click()
    release()
    await setSiteLanguage(page,'en')
    assert.equal(await box.count(),0)
    assert.ok(!(await page.locator('body').innerText()).includes(super2.name))
    await finish()
    console.log('PASS locked recovery and late overview after dismissal')
  }
} finally { await browser.close() }
